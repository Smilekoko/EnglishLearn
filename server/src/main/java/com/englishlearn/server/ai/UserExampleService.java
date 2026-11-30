package com.englishlearn.server.ai;

import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** 用户保存下来的 AI 例句。独立成表，不掺进种子例句，避免 seed 覆盖或全局可见。 */
@Service
public class UserExampleService {

    private final UserExampleRepository repository;

    public UserExampleService(UserExampleRepository repository) {
        this.repository = repository;
    }

    public record View(Long id, String sectionId, String en, String zh, String note, String createdAt) {
    }

    public List<View> list(Long userId, String sectionId) {
        return repository.findByUserIdAndSectionIdOrderByCreatedAtAsc(userId, sectionId).stream()
                .map(this::toView)
                .toList();
    }

    public View save(Long userId, String sectionId, String en, String zh, String note) {
        String cleanSection = sectionId == null ? "" : sectionId.trim();
        if (cleanSection.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少语法条目 id");
        }
        String cleanEn = require(en, "英文例句");
        String cleanZh = require(zh, "中文翻译");
        String cleanNote = note == null ? "" : note.trim();
        if (cleanEn.length() > 300 || cleanZh.length() > 300 || cleanNote.length() > 300) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "例句太长了（每项最多 300 字）");
        }
        if (repository.existsByUserIdAndSectionIdAndEn(userId, cleanSection, cleanEn)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "这句已经保存过了");
        }
        UserExample saved = repository.save(new UserExample(userId, cleanSection, cleanEn, cleanZh, cleanNote));
        return toView(saved);
    }

    public void delete(Long userId, Long id) {
        UserExample example = repository
                .findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "例句不存在"));
        repository.delete(example);
    }

    private View toView(UserExample example) {
        Instant created = example.getCreatedAt();
        return new View(
                example.getId(),
                example.getSectionId(),
                example.getEn(),
                example.getZh(),
                example.getNote(),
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
