package com.englishlearn.server.ai;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

/**
 * 用户保存的 AI 音标例词。和种子表（vowel_examples / consonant_examples）分开：
 * 种子表是公共内容，这张表是「我的单词」，只有本人可见、可删。
 */
@Entity
@Table(
        name = "user_phonetic_words",
        uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "phonetic_type", "slug", "word"}),
        indexes = @Index(name = "idx_user_phonetic_words_lookup", columnList = "user_id, phonetic_type, slug"))
public class UserPhoneticWord {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    /** vowel 或 consonant */
    @Column(name = "phonetic_type", nullable = false, length = 16)
    private String phoneticType;

    /** 对应 vowels.slug / consonants.slug */
    @Column(nullable = false, length = 32)
    private String slug;

    @Column(nullable = false, length = 64)
    private String word;

    @Column(nullable = false, length = 64)
    private String ipa;

    @Column(nullable = false, length = 120)
    private String zh;

    @Column(length = 200)
    private String note;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected UserPhoneticWord() {
        // JPA
    }

    public UserPhoneticWord(
            Long userId, String phoneticType, String slug, String word, String ipa, String zh, String note) {
        this.userId = userId;
        this.phoneticType = phoneticType;
        this.slug = slug;
        this.word = word;
        this.ipa = ipa;
        this.zh = zh;
        this.note = note;
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getPhoneticType() {
        return phoneticType;
    }

    public String getSlug() {
        return slug;
    }

    public String getWord() {
        return word;
    }

    public String getIpa() {
        return ipa;
    }

    public String getZh() {
        return zh;
    }

    public String getNote() {
        return note;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
