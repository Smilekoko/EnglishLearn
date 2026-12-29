package com.englishlearn.server.auth;

import java.util.List;

/** 鉴权与用户管理对外的 JSON 结构。 */
public record AuthDtos() {

    public record ProvidersResponse(boolean google, boolean bilibili) {
    }

    public record UserView(
            Long id,
            String nickname,
            String avatar,
            String role,
            String status,
            String provider,
            String email,
            String mid) {
    }

    public record RenameRequest(String nickname) {
    }

    public record StatusRequest(String status) {
    }

    public record AdminUserRow(
            Long id,
            String nickname,
            String avatar,
            String role,
            String status,
            String provider,
            String subject,
            String createdAt,
            String lastLoginAt) {
    }

    public record AdminUserPage(List<AdminUserRow> items, long total, int page, int size) {
    }
}
