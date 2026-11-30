package com.englishlearn.server.ai;

import com.englishlearn.server.auth.AppUser;
import com.englishlearn.server.grammar.GrammarExample;
import com.englishlearn.server.grammar.GrammarSection;
import com.englishlearn.server.grammar.GrammarSectionRepository;
import com.englishlearn.server.settings.AiSettingsService;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 生成语法例句：读用户自己的 DeepSeek Key → 组装提示词 → 调模型 → 校验并去重。
 * 生成结果不落库，用户点「保存」才写 user_examples。
 */
@Service
public class AiExampleService {

    private static final int MAX_COUNT = 5;

    private static final String SYSTEM_PROMPT = """
            你是一位英语语法老师，为中文母语的英语学习者编写例句。
            只输出 JSON 对象，格式为：
            {"examples":[{"en":"英文句子","zh":"中文翻译","note":"用一句中文说明这句如何体现所讲的语法点"}]}
            要求：
            1. 英文句子地道自然，长度 8~20 个单词，难度与学习者水平匹配。
            2. 中文翻译准确，不要直译腔。
            3. note 具体指出句子里的结构（例如「that 引导的定语从句修饰 the book」），不要空泛。
            4. 例句之间人称、时态、语境要有变化，不要与已给出的例句重复。
            5. 不要输出 JSON 以外的任何内容。
            """;

    private final DeepSeekClient deepSeek;
    private final AiSettingsService aiSettings;
    private final GrammarSectionRepository sections;
    private final ObjectMapper mapper;

    public AiExampleService(
            DeepSeekClient deepSeek,
            AiSettingsService aiSettings,
            GrammarSectionRepository sections,
            ObjectMapper mapper) {
        this.deepSeek = deepSeek;
        this.aiSettings = aiSettings;
        this.sections = sections;
        this.mapper = mapper;
    }

    public record GeneratedExample(String en, String zh, String note) {
    }

    public record Result(List<GeneratedExample> examples) {
    }

    public Result generate(AppUser user, String sectionId, Integer count) {
        if (sectionId == null || sectionId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少语法条目 id");
        }
        String apiKey = readApiKey(user);
        String baseUrl = aiSettings.baseUrl(user.getId()).orElse(null);

        GrammarSection section = sections
                .findById(sectionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "语法条目不存在"));

        int wanted = count == null ? 3 : Math.min(Math.max(count, 1), MAX_COUNT);
        String userPrompt = buildPrompt(section, wanted);

        String content = deepSeek.chat(apiKey, baseUrl, SYSTEM_PROMPT, userPrompt, 1200);
        return new Result(parse(content, wanted));
    }

    private String readApiKey(AppUser user) {
        try {
            return aiSettings
                    .plainKey(user.getId())
                    .orElseThrow(() -> new ResponseStatusException(
                            HttpStatus.BAD_REQUEST, "还没有配置 DeepSeek API Key，请先到设置页填写"));
        } catch (IllegalStateException e) {
            // 主密钥换过，旧密文解不开
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "已保存的 API Key 无法解密，请到设置页重新填写");
        }
    }

    private String buildPrompt(GrammarSection section, int wanted) {
        StringBuilder sb = new StringBuilder();
        sb.append("语法点：").append(section.getTitle());
        if (section.getEn() != null && !section.getEn().isBlank()) {
            sb.append("（").append(section.getEn()).append("）");
        }
        sb.append('\n');
        if (section.getSummary() != null && !section.getSummary().isBlank()) {
            sb.append("讲解：").append(section.getSummary()).append('\n');
        }
        List<String> points = section.getPoints();
        if (points != null && !points.isEmpty()) {
            sb.append("规则要点：\n");
            points.stream().limit(6).forEach(point -> sb.append("- ").append(point).append('\n'));
        }
        List<GrammarExample> examples = section.getExamples();
        if (examples != null && !examples.isEmpty()) {
            sb.append("已有例句（不要重复）：\n");
            examples.stream().limit(4).forEach(example -> sb.append("- ").append(example.getEn()).append('\n'));
        }
        sb.append('\n').append("请再写 ").append(wanted).append(" 个全新的例句，按约定的 JSON 格式输出。");
        return sb.toString();
    }

    private List<GeneratedExample> parse(String content, int wanted) {
        JsonNode root;
        try {
            root = mapper.readTree(content);
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI 返回的内容无法解析，请重试");
        }
        JsonNode array = root.isArray() ? root : root.path("examples");
        if (!array.isArray()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI 返回的格式不对，请重试");
        }

        Set<String> seen = new LinkedHashSet<>();
        List<GeneratedExample> result = new ArrayList<>();
        for (JsonNode node : array) {
            String en = clip(node.path("en").asText(""), 300);
            String zh = clip(node.path("zh").asText(""), 300);
            String note = clip(node.path("note").asText(""), 300);
            if (en.isEmpty() || zh.isEmpty() || !seen.add(en)) {
                continue;
            }
            result.add(new GeneratedExample(en, zh, note));
            if (result.size() >= wanted) {
                break;
            }
        }
        if (result.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI 没有生成有效例句，请重试");
        }
        return result;
    }

    private static String clip(String value, int max) {
        String trimmed = value == null ? "" : value.trim();
        return trimmed.length() > max ? trimmed.substring(0, max) : trimmed;
    }
}
