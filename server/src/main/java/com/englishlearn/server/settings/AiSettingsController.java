package com.englishlearn.server.settings;

import com.englishlearn.server.auth.AppUser;
import com.englishlearn.server.auth.AuthFilter;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** 用户设置：目前只有 AI（DeepSeek）凭据。所有接口都要求登录，且只能操作自己的数据。 */
@RestController
@RequestMapping("/api/settings")
public class AiSettingsController {

    private final AiSettingsService service;

    public AiSettingsController(AiSettingsService service) {
        this.service = service;
    }

    public record SaveAiRequest(String apiKey, String baseUrl) {
    }

    @GetMapping("/ai")
    public AiSettingsService.View get(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user) {
        return service.view(requireUser(user).getId());
    }

    @PutMapping("/ai")
    public AiSettingsService.View save(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user,
            @RequestBody SaveAiRequest request) {
        if (request == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请求体不能为空");
        }
        return service.save(requireUser(user).getId(), request.apiKey(), request.baseUrl());
    }

    @DeleteMapping("/ai")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @RequestAttribute(name = AuthFilter.ATTR_USER, required = false) AppUser user) {
        service.delete(requireUser(user).getId());
    }

    private AppUser requireUser(AppUser user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        return user;
    }
}
