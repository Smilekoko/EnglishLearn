package com.englishlearn.server.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** 登录、会话与用户资料。所有第三方登录方式（Google / B 站）统一落到 app_users + user_identities。 */
@Service
public class AuthService {

    public static final String PROVIDER_GOOGLE = "google";
    public static final String PROVIDER_BILI = "bilibili";

    private final AppUserRepository users;
    private final UserIdentityRepository identities;
    private final AuthSessionRepository sessions;
    private final AuthProperties props;
    private final SecureRandom random = new SecureRandom();

    public AuthService(
            AppUserRepository users,
            UserIdentityRepository identities,
            AuthSessionRepository sessions,
            AuthProperties props) {
        this.users = users;
        this.identities = identities;
        this.sessions = sessions;
        this.props = props;
    }

    public record LoginResult(AppUser user, String token) {
    }

    @Transactional
    public LoginResult loginWithOAuth(OAuthClient.OAuthProfile profile) {
        AppUser user = upsertOAuthUser(profile);
        String token = createSession(user);
        return new LoginResult(user, token);
    }

    private AppUser upsertOAuthUser(OAuthClient.OAuthProfile profile) {
        String subject = profile.subject() == null ? "" : profile.subject().trim();
        if (subject.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "没有拿到第三方账号标识");
        }
        String nickname = profile.nickname() == null || profile.nickname().isBlank()
                ? "用户"
                : profile.nickname().trim();
        if (nickname.length() > 64) {
            nickname = nickname.substring(0, 64);
        }
        String avatar = profile.avatar() == null ? "" : profile.avatar().trim();

        UserIdentity identity =
                identities.findByProviderAndSubject(profile.provider(), subject).orElse(null);
        AppUser user;
        if (identity == null) {
            user = users.save(new AppUser(nickname, avatar));
            identities.save(new UserIdentity(user, profile.provider(), subject, nickname, avatar));
        } else {
            String nextAvatar = avatar.isEmpty() ? identity.getAvatar() : avatar;
            identity.updateProfile(nickname, nextAvatar);
            identities.save(identity);
            user = identity.getUser();
            // 昵称允许用户在站内改过，登录时不覆盖；头像跟随第三方刷新
            user.updateProfile(user.getNickname(), nextAvatar == null ? "" : nextAvatar);
        }

        if ("BANNED".equals(user.getStatus())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "账号已被封禁");
        }
        user.touchLogin();
        return users.save(user);
    }

    @Transactional
    public String createSession(AppUser user) {
        byte[] raw = new byte[32];
        random.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        Instant expiresAt = Instant.now().plus(Duration.ofDays(props.getSessionDays()));
        sessions.save(new AuthSession(sha256(token), user.getId(), expiresAt));
        sessions.deleteByExpiresAtBefore(Instant.now());
        return token;
    }

    public Optional<AppUser> userForToken(String token) {
        if (token == null || token.isBlank()) {
            return Optional.empty();
        }
        return sessions.findByTokenHash(sha256(token))
                .filter(session -> session.getExpiresAt().isAfter(Instant.now()))
                .flatMap(session -> users.findById(session.getUserId()))
                // 封禁后已登录的会话立即失效
                .filter(user -> !"BANNED".equals(user.getStatus()));
    }

    @Transactional
    public void logout(String token) {
        if (token != null && !token.isBlank()) {
            sessions.deleteByTokenHash(sha256(token));
        }
    }

    /** 管理员由邮箱白名单（默认含 qq179621228@gmail.com）或 B 站标识白名单决定，不落库 */
    public boolean isAdmin(AppUser user) {
        return isAdminByIdentities(identities.findByUserId(user.getId()));
    }

    public boolean isAdminByIdentities(List<UserIdentity> userIdentities) {
        for (UserIdentity identity : userIdentities) {
            String subject = identity.getSubject() == null ? "" : identity.getSubject().trim();
            if (PROVIDER_GOOGLE.equals(identity.getProvider())
                    && props.getAdminEmails().contains(subject.toLowerCase())) {
                return true;
            }
            if (PROVIDER_BILI.equals(identity.getProvider())
                    && props.getAdminMids().contains(subject)) {
                return true;
            }
        }
        return false;
    }

    public AuthDtos.UserView viewOf(AppUser user) {
        List<UserIdentity> list = identities.findByUserId(user.getId());
        UserIdentity google = list.stream()
                .filter(item -> PROVIDER_GOOGLE.equals(item.getProvider()))
                .findFirst()
                .orElse(null);
        UserIdentity bili = list.stream()
                .filter(item -> PROVIDER_BILI.equals(item.getProvider()))
                .findFirst()
                .orElse(null);
        UserIdentity primary = google != null ? google : (bili != null ? bili : (list.isEmpty() ? null : list.getFirst()));

        return new AuthDtos.UserView(
                user.getId(),
                user.getNickname(),
                user.getAvatar(),
                isAdminByIdentities(list) ? "ADMIN" : "USER",
                user.getStatus(),
                primary == null ? "" : primary.getProvider(),
                google == null ? "" : google.getSubject(),
                bili == null ? "" : bili.getSubject());
    }

    public AppUser rename(AppUser user, String nickname) {
        String next = nickname == null ? "" : nickname.trim();
        if (next.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "昵称不能为空");
        }
        if (next.length() > 20) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "昵称最多 20 个字");
        }
        user.updateProfile(next, user.getAvatar());
        return users.save(user);
    }

    public AppUser requireUser(Long id) {
        return users.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "用户不存在"));
    }

    public AppUser setStatus(AppUser user, String status) {
        String next = "BANNED".equals(status) ? "BANNED" : "ACTIVE";
        user.setStatus(next);
        return users.save(user);
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("缺少 SHA-256", e);
        }
    }
}
