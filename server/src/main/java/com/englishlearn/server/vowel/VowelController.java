package com.englishlearn.server.vowel;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/vowels")
public class VowelController {

    private final VowelRepository repository;

    public VowelController(VowelRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<VowelDto> all() {
        return repository.findAllByOrderBySortOrderAsc().stream().map(VowelDto::from).toList();
    }

    @GetMapping("/{slug}")
    public VowelDto detail(@PathVariable String slug) {
        return repository
                .findBySlug(slug)
                .map(VowelDto::from)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "元音不存在"));
    }
}
