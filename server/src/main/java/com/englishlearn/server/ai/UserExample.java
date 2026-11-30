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
 * 用户保存的 AI 例句。和种子里的 grammar_sections.examples 分开：
 * 种子表是公共内容，这张表是「我的例句」，只有本人可见、可删。
 */
@Entity
@Table(
        name = "user_examples",
        uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "section_id", "en"}),
        indexes = @Index(name = "idx_user_examples_section", columnList = "user_id, section_id"))
public class UserExample {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    /** 对应 grammar_sections.id */
    @Column(name = "section_id", nullable = false, length = 64)
    private String sectionId;

    @Column(nullable = false, length = 300)
    private String en;

    @Column(nullable = false, length = 300)
    private String zh;

    @Column(length = 300)
    private String note;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected UserExample() {
        // JPA
    }

    public UserExample(Long userId, String sectionId, String en, String zh, String note) {
        this.userId = userId;
        this.sectionId = sectionId;
        this.en = en;
        this.zh = zh;
        this.note = note;
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getSectionId() {
        return sectionId;
    }

    public String getEn() {
        return en;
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
