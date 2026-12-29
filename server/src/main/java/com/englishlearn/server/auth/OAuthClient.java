package com.englishlearn.server.auth;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 标准 OAuth 2.0 授权登录客户端（Google + B 站开放平台）。
 *
 * <p>使用一次性 state 令牌 + HttpOnly Cookie 双重校验防御 CSRF。
 */
@Component
public class OAuthClient {

    private static final String GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
    private static final String GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final String GOOGLE_USERINFO_URL =
            "https://openidconnect.googleapis.com/v1/userinfo";

    private static final String BILI_AUTH_URL =
            "https://account.bilibili.com/pc/account-pc/auth/oauth";
    private static final String BILI_TOKEN_URL =
            "https://api.bilibili.com/x/account-oauth2/v1/token";
    private static final String BILI_USERINFO_URL =
            "https://member.bilibili.com/arcopen/fn/user/account/info";

    private static final Duration STATE_TTL = Duration.ofMinutes(10);

    private final AuthProperties props;
    private final ObjectMapper mapper;
    private final SecureRandom random = new SecureRandom();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final Map<String, StateEntry> states = new ConcurrentHashMap<>();

    public OAuthClient(AuthProperties props, ObjectMapper mapper) {
        this.props = props;
        this.mapper = mapper;
    }

    public record StateEntry(String provider, String returnTo, String loginPath, Instant expiresAt) {
    }

    public record OAuthProfile(
            String provider, String subject, String email, String nickname, String avatar) {
    }

    public String createState(String provider, String returnTo, String loginPath) {
        byte[] raw = new byte[32];
        random.nextBytes(raw);
        String state = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        states.put(state, new StateEntry(provider, returnTo, loginPath, Instant.now().plus(STATE_TTL)));
        pruneStates();
        return state;
    }

    public StateEntry consumeState(String state, String provider) {
        if (state == null || state.isBlank()) {
            return null;
        }
        StateEntry entry = states.remove(state);
        if (entry == null) {
            return null;
        }
        if (!provider.equals(entry.provider()) || entry.expiresAt().isBefore(Instant.now())) {
            return null;
        }
        return entry;
    }

    public String buildAuthorizeUrl(String provider, String origin, String state) {
        String callbackUrl = resolveBase(origin) + "/api/auth/oauth/" + provider + "/callback";
        if (AuthService.PROVIDER_GOOGLE.equals(provider)) {
            if (!props.isGoogleEnabled()) {
                throw new ResponseStatusException(
                        HttpStatus.SERVICE_UNAVAILABLE,
                        "服务端尚未配置 Google OAuth（GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET）");
            }
            return GOOGLE_AUTH_URL
                    + "?client_id=" + enc(props.getGoogleClientId())
                    + "&redirect_uri=" + enc(callbackUrl)
                    + "&response_type=code"
                    + "&scope=" + enc("openid email profile")
                    + "&state=" + enc(state)
                    + "&prompt=select_account";
        }
        if (AuthService.PROVIDER_BILI.equals(provider)) {
            if (!props.isBiliEnabled()) {
                throw new ResponseStatusException(
                        HttpStatus.SERVICE_UNAVAILABLE,
                        "服务端尚未配置 B 站开放平台 OAuth（BILI_CLIENT_ID / BILI_CLIENT_SECRET）");
            }
            return BILI_AUTH_URL
                    + "?client_id=" + enc(props.getBiliClientId())
                    + "&gourl=" + enc(callbackUrl)
                    + "&state=" + enc(state);
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "不支持的登录方式");
    }

    public OAuthProfile exchangeCode(String provider, String origin, String code) {
        if (AuthService.PROVIDER_GOOGLE.equals(provider)) {
            return exchangeGoogle(origin, code);
        }
        if (AuthService.PROVIDER_BILI.equals(provider)) {
            return exchangeBili(code);
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "不支持的登录方式");
    }

    private OAuthProfile exchangeGoogle(String origin, String code) {
        if (!props.isGoogleEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "服务端尚未配置 Google OAuth");
        }
        String redirectUri = resolveBase(origin) + "/api/auth/oauth/google/callback";
        String form = "code=" + enc(code)
                + "&client_id=" + enc(props.getGoogleClientId())
                + "&client_secret=" + enc(props.getGoogleClientSecret())
                + "&redirect_uri=" + enc(redirectUri)
                + "&grant_type=authorization_code";

        JsonNode tokenNode = postForm(GOOGLE_TOKEN_URL, form, "连接 Google 授权服务失败，请重试");
        String accessToken = tokenNode.path("access_token").asText("");
        if (accessToken.isBlank()) {
            String desc = tokenNode.path("error_description").asText("Google 授权码换取令牌失败，请重新登录");
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, desc);
        }

        JsonNode info = getJson(GOOGLE_USERINFO_URL, "Bearer " + accessToken, null, "获取 Google 用户信息失败，请重试");
        String rawEmail = info.path("email").asText("").trim();
        boolean verified = info.path("email_verified").isMissingNode()
                || info.path("email_verified").asBoolean(true);
        String email = !rawEmail.isEmpty() && verified ? rawEmail.toLowerCase() : "";
        String sub = info.path("sub").asText("").trim();
        String subject = !email.isEmpty() ? email : sub;
        if (subject.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "无法读取 Google 账号信息，请重试");
        }
        String name = info.path("name").asText("").trim();
        if (name.isEmpty()) {
            name = !email.isEmpty() ? email.split("@", 2)[0] : "Google 用户";
        }
        String avatar = info.path("picture").asText("").trim();
        return new OAuthProfile(AuthService.PROVIDER_GOOGLE, subject, email, name, avatar);
    }

    private OAuthProfile exchangeBili(String code) {
        if (!props.isBiliEnabled()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "服务端尚未配置 B 站开放平台 OAuth");
        }
        String form = "client_id=" + enc(props.getBiliClientId())
                + "&client_secret=" + enc(props.getBiliClientSecret())
                + "&grant_type=authorization_code"
                + "&code=" + enc(code);

        JsonNode tokenNode = postForm(BILI_TOKEN_URL, form, "连接 B 站授权服务失败，请重试");
        JsonNode data = tokenNode.path("data");
        String accessToken = data.path("access_token").asText("");
        if (tokenNode.path("code").asInt(-1) != 0 || accessToken.isBlank()) {
            String msg = tokenNode.path("message").asText("B 站授权码换取令牌失败，请重试");
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, msg);
        }

        String openid = data.path("open_id").asText(data.path("openid").asText("")).trim();
        String name = "";
        String avatar = "";

        try {
            String url = BILI_USERINFO_URL
                    + "?client_id=" + enc(props.getBiliClientId())
                    + "&access_token=" + enc(accessToken);
            JsonNode infoNode = getJson(url, null, accessToken, "获取 B 站用户信息失败");
            if (infoNode.path("code").asInt(-1) == 0 && infoNode.path("data").isObject()) {
                JsonNode infoData = infoNode.path("data");
                String fetchedId = infoData.path("openid").asText(infoData.path("open_id").asText("")).trim();
                if (!fetchedId.isEmpty()) {
                    openid = fetchedId;
                }
                name = infoData.path("name").asText("").trim();
                avatar = infoData.path("face").asText("").trim();
            }
        } catch (RuntimeException ignored) {
            // 降级：若已拿到 openid，则使用默认昵称
        }

        if (openid.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "未获取到 B 站开放平台用户标识（openid）");
        }
        if (name.isEmpty()) {
            name = "B站用户_" + openid.substring(0, Math.min(openid.length(), 8));
        }
        return new OAuthProfile(AuthService.PROVIDER_BILI, openid, "", name, avatar);
    }

    private JsonNode postForm(String url, String formBody, String errorMessage) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .header("Accept", "application/json")
                .timeout(Duration.ofSeconds(10))
                .POST(HttpRequest.BodyPublishers.ofString(formBody, StandardCharsets.UTF_8))
                .build();
        try {
            HttpResponse<String> response =
                    http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String body = response.body() == null || response.body().isBlank() ? "{}" : response.body();
            return mapper.readTree(body);
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, errorMessage, e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, errorMessage, e);
        }
    }

    private JsonNode getJson(String url, String authorization, String biliAccessToken, String errorMessage) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                .header("Accept", "application/json")
                .timeout(Duration.ofSeconds(10))
                .GET();
        if (authorization != null && !authorization.isBlank()) {
            builder.header("Authorization", authorization);
        }
        if (biliAccessToken != null && !biliAccessToken.isBlank()) {
            builder.header("Access-Token", biliAccessToken);
        }
        try {
            HttpResponse<String> response =
                    http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String body = response.body() == null || response.body().isBlank() ? "{}" : response.body();
            return mapper.readTree(body);
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, errorMessage, e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, errorMessage, e);
        }
    }

    private String resolveBase(String origin) {
        String configured = props.getOauthRedirectBase();
        if (!configured.isEmpty()) {
            return configured.endsWith("/") ? configured.substring(0, configured.length() - 1) : configured;
        }
        return origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin;
    }

    private void pruneStates() {
        Instant now = Instant.now();
        states.entrySet().removeIf(entry -> entry.getValue().expiresAt().isBefore(now));
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
