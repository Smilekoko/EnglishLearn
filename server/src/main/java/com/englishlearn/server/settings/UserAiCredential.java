package com.englishlearn.server.settings;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

/**
 * 用户自己的 AI 凭据。API Key 只以密文保存（AES-GCM），
 * 明文永不落库、也永不通过接口返回；列表页只显示 keyHint（末 4 位）。
 */
@Entity
@Table(
        name = "user_ai_credentials",
        uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "provider"}))
public class UserAiCredential {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    /** deepseek / openai / ... 预留给多供应商 */
    @Column(nullable = false, length = 32)
    private String provider = "deepseek";

    /** Base64(iv || 密文 || tag)，由 AiKeyCipher 生成 */
    @Column(name = "encrypted_key", nullable = false, length = 1024)
    private String encryptedKey;

    /** 末 4 位，仅用于界面提示，不含敏感信息 */
    @Column(name = "key_hint", length = 8)
    private String keyHint;

    /** 预留：自定义接口地址（如代理网关） */
    @Column(name = "base_url", length = 255)
    private String baseUrl;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at")
    private Instant updatedAt;

    protected UserAiCredential() {
        // JPA
    }

    public UserAiCredential(Long userId, String provider, String encryptedKey, String keyHint, String baseUrl) {
        this.userId = userId;
        this.provider = provider;
        this.encryptedKey = encryptedKey;
        this.keyHint = keyHint;
        this.baseUrl = baseUrl;
    }

    public void update(String encryptedKey, String keyHint, String baseUrl) {
        this.encryptedKey = encryptedKey;
        this.keyHint = keyHint;
        this.baseUrl = baseUrl;
        this.updatedAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getProvider() {
        return provider;
    }

    public String getEncryptedKey() {
        return encryptedKey;
    }

    public String getKeyHint() {
        return keyHint;
    }

    public String getBaseUrl() {
        return baseUrl;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
