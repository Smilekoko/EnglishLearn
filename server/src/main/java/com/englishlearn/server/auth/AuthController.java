package com.englishlearn.server.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final String OAUTH_STATE_COOKIE = "EL_OAUTH_STATE";

    private final AuthService auth;
    private final AuthProperties props;
    private final OAuthClient oauth;

    public AuthController(AuthService auth, AuthProperties props, OAuthClient oauth) {
        this.auth = auth;
        this.props = props;
        this.oauth = oauth;
    }

    /** 返回服务端当前已启用的 OAuth 登录方式 */
    @GetMapping("/providers")
    public AuthDtos.ProvidersResponse providers() {
        return new AuthDtos.ProvidersResponse(props.isGoogleEnabled(), props.isBiliEnabled());
    }

    /** 发起 Google / B 站 OAuth 2.0 授权跳转 */
    @GetMapping("/oauth/{provider}/start")
    public ResponseEntity<Void> startOAuth(
            @PathVariable String provider,
            @RequestParam(required = false) String returnTo,
            @RequestParam(required = false) String loginPath,
            HttpServletRequest request,
            HttpServletResponse response) {
        String safeLogin = sanitizeLocalPath(loginPath, "/#/login");
        String safeReturn = sanitizeLocalPath(returnTo, "/#/");

        try {
            String state = oauth.createState(provider, safeReturn, safeLogin);
            String authorizeUrl = oauth.buildAuthorizeUrl(provider, resolveOrigin(request), state);
            response.addHeader(HttpHeaders.SET_COOKIE, oauthStateCookie(state, 600).toString());
            return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(authorizeUrl)).build();
        } catch (ResponseStatusException e) {
            String msg = e.getReason() == null ? "发起授权登录失败" : e.getReason();
            return redirectTo(appendQueryParam(safeLogin, "authError", msg));
        }
    }

    /** 处理 Google / B 站 OAuth 回调并写入会话 Cookie */
    @GetMapping("/oauth/{provider}/callback")
    public ResponseEntity<Void> callbackOAuth(
            @PathVariable String provider,
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String state,
            @RequestParam(required = false) String error,
            @RequestParam(name = "error_description", required = false) String errorDescription,
            @CookieValue(value = OAUTH_STATE_COOKIE, required = false) String stateCookie,
            HttpServletRequest request,
            HttpServletResponse response) {
        response.addHeader(HttpHeaders.SET_COOKIE, oauthStateCookie("", 0).toString());

        OAuthClient.StateEntry entry = oauth.consumeState(state, provider);
        String loginPath = entry != null ? entry.loginPath() : "/#/login";
        String returnTo = entry != null ? entry.returnTo() : "/#/";

        if (error != null && !error.isBlank()) {
            String msg = "access_denied".equals(error)
                    ? "已取消授权登录"
                    : (errorDescription != null && !errorDescription.isBlank()
                            ? errorDescription
                            : "授权失败：" + error);
            return redirectTo(appendQueryParam(loginPath, "authError", msg));
        }

        if (entry == null || stateCookie == null || !stateCookie.equals(state)) {
            return redirectTo(appendQueryParam(loginPath, "authError", "授权状态已失效或校验失败，请重新点击登录"));
        }

        if (code == null || code.isBlank()) {
            return redirectTo(appendQueryParam(loginPath, "authError", "缺少授权码，请重新登录"));
        }

        try {
            OAuthClient.OAuthProfile profile =
                    oauth.exchangeCode(provider, resolveOrigin(request), code);
            AuthService.LoginResult login = auth.loginWithOAuth(profile);
            response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie(login.token()).toString());
            return redirectTo(returnTo);
        } catch (ResponseStatusException e) {
            String msg = e.getReason() == null ? "授权登录失败，请重试" : e.getReason();
            return redirectTo(appendQueryParam(loginPath, "authError", msg));
        }
    }

    @GetMapping("/me")
    public AuthDtos.UserView me(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "未登录");
        }
        return auth.viewOf(user);
    }

    @PatchMapping("/me")
    public AuthDtos.UserView rename(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @RequestBody AuthDtos.RenameRequest request) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "未登录");
        }
        AppUser updated = auth.rename(user, request.nickname());
        return auth.viewOf(updated);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
            @CookieValue(value = AuthFilter.COOKIE, required = false) String token,
            HttpServletRequest request,
            HttpServletResponse response) {
        auth.logout(token != null ? token : AuthFilter.readCookie(request));
        response.addHeader(HttpHeaders.SET_COOKIE, clearCookie().toString());
        return ResponseEntity.noContent().build();
    }

    private ResponseCookie sessionCookie(String token) {
        return ResponseCookie.from(AuthFilter.COOKIE, token)
                .httpOnly(true)
                .secure(props.isCookieSecure())
                .path("/")
                .sameSite("Lax")
                .maxAge(Duration.ofDays(props.getSessionDays()))
                .build();
    }

    private ResponseCookie clearCookie() {
        return ResponseCookie.from(AuthFilter.COOKIE, "")
                .httpOnly(true)
                .secure(props.isCookieSecure())
                .path("/")
                .sameSite("Lax")
                .maxAge(0)
                .build();
    }

    private ResponseCookie oauthStateCookie(String value, long maxAgeSeconds) {
        return ResponseCookie.from(OAUTH_STATE_COOKIE, value)
                .httpOnly(true)
                .secure(props.isCookieSecure())
                .path("/api/auth")
                .sameSite("Lax")
                .maxAge(maxAgeSeconds)
                .build();
    }

    private static ResponseEntity<Void> redirectTo(String location) {
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(location)).build();
    }

    private static String sanitizeLocalPath(String raw, String fallback) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty() || !value.startsWith("/") || value.startsWith("//") || value.length() > 512) {
            return fallback;
        }
        return value;
    }

    private static String appendQueryParam(String path, String key, String value) {
        String sep = path.contains("?") ? "&" : "?";
        return path + sep
                + URLEncoder.encode(key, StandardCharsets.UTF_8)
                + "="
                + URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static String resolveOrigin(HttpServletRequest request) {
        String forwardedProto = request.getHeader("X-Forwarded-Proto");
        String forwardedHost = request.getHeader("X-Forwarded-Host");
        String scheme = (forwardedProto != null && !forwardedProto.isBlank())
                ? forwardedProto.split(",")[0].trim()
                : request.getScheme();
        if (forwardedHost != null && !forwardedHost.isBlank()) {
            return scheme + "://" + forwardedHost.split(",")[0].trim();
        }
        String host = request.getHeader("Host");
        if (host != null && !host.isBlank()) {
            return scheme + "://" + host;
        }
        int port = request.getServerPort();
        boolean defaultPort = ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
        return defaultPort
                ? scheme + "://" + request.getServerName()
                : scheme + "://" + request.getServerName() + ":" + port;
    }
}
