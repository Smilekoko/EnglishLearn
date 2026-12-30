package com.englishlearn.server.consonant;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/consonants")
public class ConsonantController {

    private final ConsonantRepository repository;

    public ConsonantController(ConsonantRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<ConsonantDto> all() {
        return repository.findAllByOrderBySortOrderAsc().stream()
                .map(ConsonantDto::from)
                .toList();
    }

    @GetMapping("/{slug}")
    public ConsonantDto detail(@PathVariable String slug) {
        return repository
                .findBySlug(slug)
                .map(ConsonantDto::from)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "辅音不存在"));
    }
}
