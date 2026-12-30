package com.englishlearn.server.ai;

import com.englishlearn.server.auth.AppUser;
import com.englishlearn.server.auth.AuthFilter;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** AI 能力入口：按语法点生成新例句、按音标生成更多例词。 */
@RestController
@RequestMapping("/api/ai")
public class AiController {

    private final AiExampleService examples;
    private final AiPhoneticWordService phoneticWords;

    public AiController(AiExampleService examples, AiPhoneticWordService phoneticWords) {
        this.examples = examples;
        this.phoneticWords = phoneticWords;
    }

    public record GenerateRequest(String sectionId, Integer count) {
    }

    public record GeneratePhoneticWordsRequest(String type, String slug, Integer count) {
    }

    @PostMapping("/examples")
    public AiExampleService.Result generate(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @RequestBody GenerateRequest request) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请求体不能为空");
        }
        return examples.generate(user, request.sectionId(), request.count());
    }

    @PostMapping("/phonetic-words")
    public AiPhoneticWordService.Result generatePhoneticWords(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @RequestBody GeneratePhoneticWordsRequest request) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请求体不能为空");
        }
        return phoneticWords.generate(user, request.type(), request.slug(), request.count());
    }
}
