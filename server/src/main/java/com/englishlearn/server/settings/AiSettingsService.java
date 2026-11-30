package com.englishlearn.server.settings;

import java.time.Instant;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * 用户的 AI 设置。对外只暴露「是否已配置 / 末 4 位 / 更新时间」，
 * 明文 Key 只在服务端内部解密，供后续 AI 功能调用供应商使用。
 */
@Service
public class AiSettingsService {

    public static final String PROVIDER_DEEPSEEK = "deepseek";

    private final UserAiCredentialRepository credentials;
    private final AiKeyCipher cipher;

    public AiSettingsService(UserAiCredentialRepository credentials, AiKeyCipher cipher) {
        this.credentials = credentials;
        this.cipher = cipher;
    }

    public record View(
            String provider, boolean configured, String keyHint, String baseUrl, String updatedAt) {
    }

    public View view(Long userId) {
        return credentials
                .findByUserIdAndProvider(userId, PROVIDER_DEEPSEEK)
                .map(this::toView)
                .orElseGet(() -> new View(PROVIDER_DEEPSEEK, false, "", null, null));
    }

    @Transactional
    public View save(Long userId, String apiKey, String baseUrl) {
        String key = normalizeKey(apiKey);
        String hint = key.length() >= 4 ? "…" + key.substring(key.length() - 4) : "";
        String url = normalizeBaseUrl(baseUrl);
        String encrypted = cipher.encrypt(key);

        UserAiCredential credential = credentials
                .findByUserIdAndProvider(userId, PROVIDER_DEEPSEEK)
                .orElseGet(() -> new UserAiCredential(userId, PROVIDER_DEEPSEEK, encrypted, hint, url));
        credential.update(encrypted, hint, url);
        return toView(credentials.save(credential));
    }

    @Transactional
    public void delete(Long userId) {
        credentials
                .findByUserIdAndProvider(userId, PROVIDER_DEEPSEEK)
                .ifPresent(credentials::delete);
    }

    /** 给 AI 功能内部用：拿到明文 key；不要在接口里返回它 */
    public Optional<String> plainKey(Long userId) {
        return credentials
                .findByUserIdAndProvider(userId, PROVIDER_DEEPSEEK)
                .map(credential -> cipher.decrypt(credential.getEncryptedKey()));
    }

    /** 用户自定义的接口地址（可空，空则用 DeepSeek 官方地址） */
    public Optional<String> baseUrl(Long userId) {
        return credentials
                .findByUserIdAndProvider(userId, PROVIDER_DEEPSEEK)
                .map(UserAiCredential::getBaseUrl)
                .filter(value -> value != null && !value.isBlank());
    }

    private View toView(UserAiCredential credential) {
        Instant updated = credential.getUpdatedAt() != null
                ? credential.getUpdatedAt()
                : credential.getCreatedAt();
        return new View(
                credential.getProvider(),
                true,
                credential.getKeyHint() == null ? "" : credential.getKeyHint(),
                credential.getBaseUrl(),
                updated == null ? null : updated.toString());
    }

    private String normalizeKey(String apiKey) {
        String value = apiKey == null ? "" : apiKey.trim();
        if (value.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请填写 API Key");
        }
        if (value.length() < 8 || value.length() > 256) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "API Key 长度不合法");
        }
        if (value.chars().anyMatch(Character::isWhitespace)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "API Key 里不能有空格或换行");
        }
        return value;
    }

    private String normalizeBaseUrl(String baseUrl) {
        String value = baseUrl == null ? "" : baseUrl.trim();
        if (value.isEmpty()) {
            return null;
        }
        if (!value.startsWith("https://") && !value.startsWith("http://")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "接口地址必须以 http(s):// 开头");
        }
        if (value.length() > 255) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "接口地址过长");
        }
        return value;
    }
}
