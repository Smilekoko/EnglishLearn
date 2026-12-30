package com.englishlearn.server.ai;

import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** 用户保存下来的 AI 音标例词。独立成表，不掺进种子词库。 */
@Service
public class UserPhoneticWordService {

    private final UserPhoneticWordRepository repository;

    public UserPhoneticWordService(UserPhoneticWordRepository repository) {
        this.repository = repository;
    }

    public record View(
            Long id, String type, String slug, String word, String ipa, String zh, String note, String createdAt) {
    }

    public List<View> list(Long userId, String type, String slug) {
        String cleanType = normalizeType(type);
        String cleanSlug = require(slug, "音标标识");
        return repository
                .findByUserIdAndPhoneticTypeAndSlugOrderByCreatedAtAsc(userId, cleanType, cleanSlug)
                .stream()
                .map(this::toView)
                .toList();
    }

    public View save(Long userId, String type, String slug, String word, String ipa, String zh, String note) {
        String cleanType = normalizeType(type);
        String cleanSlug = require(slug, "音标标识");
        String cleanWord = require(word, "单词");
        String cleanIpa = require(ipa, "音标");
        String cleanZh = require(zh, "中文释义");
        String cleanNote = note == null ? "" : note.trim();
        if (cleanWord.length() > 64 || cleanIpa.length() > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "单词或音标太长了（最多 64 字）");
        }
        if (cleanZh.length() > 120) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "中文释义太长了（最多 120 字）");
        }
        if (cleanNote.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "发音提示太长了（最多 200 字）");
        }
        if (repository.existsByUserIdAndPhoneticTypeAndSlugAndWordIgnoreCase(
                userId, cleanType, cleanSlug, cleanWord)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "这个单词已经保存过了");
        }
        UserPhoneticWord saved = repository.save(
                new UserPhoneticWord(userId, cleanType, cleanSlug, cleanWord, cleanIpa, cleanZh, cleanNote));
        return toView(saved);
    }

    public void delete(Long userId, Long id) {
        UserPhoneticWord item = repository
                .findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "单词不存在"));
        repository.delete(item);
    }

    static String normalizeType(String type) {
        String clean = type == null ? "" : type.trim().toLowerCase();
        if (!"vowel".equals(clean) && !"consonant".equals(clean)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "音标类型必须是 vowel 或 consonant");
        }
        return clean;
    }

    private View toView(UserPhoneticWord item) {
        Instant created = item.getCreatedAt();
        return new View(
                item.getId(),
                item.getPhoneticType(),
                item.getSlug(),
                item.getWord(),
                item.getIpa(),
                item.getZh(),
                item.getNote(),
                created == null ? null : created.toString());
    }

    private String require(String value, String label) {
        String trimmed = value == null ? "" : value.trim();
        if (trimmed.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, label + "不能为空");
        }
        return trimmed;
    }
}
