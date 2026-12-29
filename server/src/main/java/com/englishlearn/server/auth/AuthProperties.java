package com.englishlearn.server.auth;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 鉴权与 OAuth 配置。管理员不落库，由邮箱白名单（默认内置 qq179621228@gmail.com）
 * 与可选的 B 站标识白名单决定。
 */
@Component
public class AuthProperties {

    public static final String DEFAULT_ADMIN_EMAIL = "qq179621228@gmail.com";

    private static final Logger log = LoggerFactory.getLogger(AuthProperties.class);

    private final Set<String> adminEmails;
    private final Set<String> adminMids;
    private final int sessionDays;
    private final boolean cookieSecure;
    private final String googleClientId;
    private final String googleClientSecret;
    private final String biliClientId;
    private final String biliClientSecret;
    private final String oauthRedirectBase;

    public AuthProperties(
            @Value("${app.auth.admin-emails:}") String adminEmails,
            @Value("${app.auth.admin-mids:}") String adminMids,
            @Value("${app.auth.session-days:30}") int sessionDays,
            @Value("${app.auth.cookie-secure:false}") boolean cookieSecure,
            @Value("${app.auth.google-client-id:}") String googleClientId,
            @Value("${app.auth.google-client-secret:}") String googleClientSecret,
            @Value("${app.auth.bili-client-id:}") String biliClientId,
            @Value("${app.auth.bili-client-secret:}") String biliClientSecret,
            @Value("${app.auth.oauth-redirect-base:}") String oauthRedirectBase) {
        Set<String> emails = new LinkedHashSet<>();
        emails.add(DEFAULT_ADMIN_EMAIL);
        Arrays.stream(adminEmails.split(","))
                .map(String::trim)
                .map(String::toLowerCase)
                .filter(value -> !value.isEmpty())
                .forEach(emails::add);
        this.adminEmails = Set.copyOf(emails);

        this.adminMids = Arrays.stream(adminMids.split(","))
                .map(String::trim)
                .filter(value -> !value.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
        this.sessionDays = sessionDays;
        this.cookieSecure = cookieSecure;
        this.googleClientId = googleClientId == null ? "" : googleClientId.trim();
        this.googleClientSecret = googleClientSecret == null ? "" : googleClientSecret.trim();
        this.biliClientId = biliClientId == null ? "" : biliClientId.trim();
        this.biliClientSecret = biliClientSecret == null ? "" : biliClientSecret.trim();
        this.oauthRedirectBase = oauthRedirectBase == null ? "" : oauthRedirectBase.trim();

        log.info(
                "管理员白名单已加载：邮箱 {} 个，B 站标识 {} 个；OAuth 启用状态：google={}, bilibili={}",
                this.adminEmails.size(),
                this.adminMids.size(),
                isGoogleEnabled(),
                isBiliEnabled());
    }

    public Set<String> getAdminEmails() {
        return adminEmails;
    }

    public Set<String> getAdminMids() {
        return adminMids;
    }

    public int getSessionDays() {
        return sessionDays;
    }

    public boolean isCookieSecure() {
        return cookieSecure;
    }

    public String getGoogleClientId() {
        return googleClientId;
    }

    public String getGoogleClientSecret() {
        return googleClientSecret;
    }

    public String getBiliClientId() {
        return biliClientId;
    }

    public String getBiliClientSecret() {
        return biliClientSecret;
    }

    public String getOauthRedirectBase() {
        return oauthRedirectBase;
    }

    public boolean isGoogleEnabled() {
        return !googleClientId.isEmpty() && !googleClientSecret.isEmpty();
    }

    public boolean isBiliEnabled() {
        return !biliClientId.isEmpty() && !biliClientSecret.isEmpty();
    }
}
