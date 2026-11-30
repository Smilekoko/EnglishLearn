package com.englishlearn.server.ai;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * DeepSeek 对话接口（OpenAI 兼容格式）。
 *
 * <p>Key 由调用方从用户设置里解密后传入，这里不落库、不打日志。
 */
@Component
public class DeepSeekClient {

    private static final String DEFAULT_BASE_URL = "https://api.deepseek.com";
    private static final String MODEL = "deepseek-chat";

    private final ObjectMapper mapper;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public DeepSeekClient(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    /**
     * 发一次对话请求，返回模型输出的文本内容。
     *
     * @param baseUrl 用户自定义地址，可空（默认官方地址）
     */
    public String chat(String apiKey, String baseUrl, String systemPrompt, String userPrompt, int maxTokens) {
        String url = normalizeBase(baseUrl) + "/chat/completions";

        Map<String, Object> payload = Map.of(
                "model", MODEL,
                "messages", List.of(
                        Map.of("role", "system", "content", systemPrompt),
                        Map.of("role", "user", "content", userPrompt)),
                "temperature", 1.0,
                "max_tokens", maxTokens,
                "stream", false,
                "response_format", Map.of("type", "json_object"));

        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .header("Authorization", "Bearer " + apiKey)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .timeout(Duration.ofSeconds(60))
                .POST(HttpRequest.BodyPublishers.ofString(
                        mapper.writeValueAsString(payload), StandardCharsets.UTF_8))
                .build();

        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (java.io.IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "连接 DeepSeek 失败，请检查网络或接口地址", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "请求被中断", e);
        }

        int status = response.statusCode();
        if (status == 401) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "API Key 无效或已失效，请到设置页重新填写");
        }
        if (status == 402) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "DeepSeek 账户余额不足");
        }
        if (status == 429) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "请求过于频繁，请稍后再试");
        }
        if (status != 200) {
            String detail = errorMessage(response.body());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "DeepSeek 返回异常（HTTP " + status + "）" + (detail.isEmpty() ? "" : "：" + detail));
        }

        JsonNode node = mapper.readTree(response.body());
        JsonNode content = node.path("choices").path(0).path("message").path("content");
        if (content.isMissingNode() || content.asText().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "DeepSeek 没有返回内容，请重试");
        }
        return content.asText();
    }

    private static String normalizeBase(String baseUrl) {
        String value = baseUrl == null || baseUrl.isBlank() ? DEFAULT_BASE_URL : baseUrl.trim();
        return value.endsWith("/") ? value.substring(0, value.length() - 1) : value;
    }

    /** 从 {"error":{"message":"..."}} 里取一句可读的错误，取不到就返回空串 */
    private String errorMessage(String body) {
        try {
            JsonNode node = mapper.readTree(body == null || body.isBlank() ? "{}" : body);
            String message = node.path("error").path("message").asText("");
            return message.length() > 160 ? message.substring(0, 160) : message;
        } catch (RuntimeException e) {
            return "";
        }
    }
}
