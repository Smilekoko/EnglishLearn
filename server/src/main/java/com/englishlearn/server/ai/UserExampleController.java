package com.englishlearn.server.ai;

import com.englishlearn.server.auth.AppUser;
import com.englishlearn.server.auth.AuthFilter;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** 「我的例句」：AI 生成后由用户主动保存的句子，只有本人可见。 */
@RestController
@RequestMapping("/api/examples")
public class UserExampleController {

    private final UserExampleService service;

    public UserExampleController(UserExampleService service) {
        this.service = service;
    }

    public record SaveRequest(String sectionId, String en, String zh, String note) {
    }

    @GetMapping
    public List<UserExampleService.View> list(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @RequestParam String sectionId) {
        return service.list(requireUser(user).getId(), sectionId);
    }

    @PostMapping
    public UserExampleService.View save(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @RequestBody SaveRequest request) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请求体不能为空");
        }
        return service.save(
                requireUser(user).getId(), request.sectionId(), request.en(), request.zh(), request.note());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @PathVariable Long id) {
        service.delete(requireUser(user).getId(), id);
    }

    private AppUser requireUser(AppUser user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        return user;
    }
}
