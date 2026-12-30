package com.englishlearn.server.ai;

import com.englishlearn.server.auth.AppUser;
import com.englishlearn.server.consonant.Consonant;
import com.englishlearn.server.consonant.ConsonantExample;
import com.englishlearn.server.consonant.ConsonantRepository;
import com.englishlearn.server.settings.AiSettingsService;
import com.englishlearn.server.vowel.Vowel;
import com.englishlearn.server.vowel.VowelExample;
import com.englishlearn.server.vowel.VowelRepository;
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
 * 为指定音标生成更多高频例词：读用户自己的 DeepSeek Key → 组装提示词 → 调模型 → 校验并去重。
 * 生成结果不落库，用户点「保存」才写 user_phonetic_words。
 */
@Service
public class AiPhoneticWordService {

    private static final int MAX_COUNT = 10;

    private static final String SYSTEM_PROMPT = """
            你是一位英语语音老师，为中文母语的英语学习者推荐包含目标英式（RP/DJ）音标的高频例词。
            只输出 JSON 对象，格式为：
            {"words":[{"word":"apple","ipa":"/ˈæpl/","zh":"苹果","note":"字母 a 发 /æ/"}]}
            要求：
            1. 每个单词必须真实、常用，且英式发音中确实包含目标音标。
            2. ipa 使用标准 DJ/英式国际音标并带斜杠 /.../。
            3. zh 给出简明准确的中文释义。
            4. note 用简短中文点出是哪个字母或字母组合发这个音（例如「字母 ea 发 /iː/」「词首 th 发 /θ/」）。
            5. 不要与已有例词重复，词性和日常场景尽量多样。
            6. 不要输出 JSON 以外的任何内容。
            """;

    private final DeepSeekClient deepSeek;
    private final AiSettingsService aiSettings;
    private final VowelRepository vowels;
    private final ConsonantRepository consonants;
    private final ObjectMapper mapper;

    public AiPhoneticWordService(
            DeepSeekClient deepSeek,
            AiSettingsService aiSettings,
            VowelRepository vowels,
            ConsonantRepository consonants,
            ObjectMapper mapper) {
        this.deepSeek = deepSeek;
        this.aiSettings = aiSettings;
        this.vowels = vowels;
        this.consonants = consonants;
        this.mapper = mapper;
    }

    public record GeneratedWord(String word, String ipa, String zh, String note) {
    }

    public record Result(List<GeneratedWord> words) {
    }

    public Result generate(AppUser user, String type, String slug, Integer count) {
        String cleanType = UserPhoneticWordService.normalizeType(type);
        String cleanSlug = slug == null ? "" : slug.trim();
        if (cleanSlug.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少音标标识");
        }
        String apiKey = readApiKey(user);
        String baseUrl = aiSettings.baseUrl(user.getId()).orElse(null);

        PhoneticInfo info = loadPhonetic(cleanType, cleanSlug);
        int wanted = count == null ? 5 : Math.min(Math.max(count, 1), MAX_COUNT);
        String userPrompt = buildPrompt(info, wanted);

        String content = deepSeek.chat(apiKey, baseUrl, SYSTEM_PROMPT, userPrompt, 1200);
        return new Result(parse(content, wanted, info.existingWords()));
    }

    private record PhoneticInfo(
            String kindLabel,
            String symbol,
            String label,
            String tip,
            List<String> existingWords) {
    }

    private PhoneticInfo loadPhonetic(String type, String slug) {
        if ("vowel".equals(type)) {
            Vowel vowel = vowels
                    .findBySlug(slug)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "元音不存在"));
            List<String> existing = new ArrayList<>();
            existing.add(vowel.getWord());
            for (VowelExample ex : vowel.getExamples()) {
                existing.add(ex.getWord());
            }
            return new PhoneticInfo("元音", vowel.getSymbol(), vowel.getLabel(), vowel.getTip(), existing);
        }
        Consonant consonant = consonants
                .findBySlug(slug)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "辅音不存在"));
        List<String> existing = new ArrayList<>();
        existing.add(consonant.getWord());
        for (ConsonantExample ex : consonant.getExamples()) {
            existing.add(ex.getWord());
        }
        return new PhoneticInfo("辅音", consonant.getSymbol(), consonant.getLabel(), consonant.getTip(), existing);
    }

    private String readApiKey(AppUser user) {
        try {
            return aiSettings
                    .plainKey(user.getId())
                    .orElseThrow(() -> new ResponseStatusException(
                            HttpStatus.BAD_REQUEST, "还没有配置 DeepSeek API Key，请先到设置页填写"));
        } catch (IllegalStateException e) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "已保存的 API Key 无法解密，请到设置页重新填写");
        }
    }

    private String buildPrompt(PhoneticInfo info, int wanted) {
        StringBuilder sb = new StringBuilder();
        sb.append("目标音标：/").append(info.symbol()).append("/（")
                .append(info.kindLabel()).append(" · ").append(info.label()).append("）\n");
        if (info.tip() != null && !info.tip().isBlank()) {
            sb.append("发音要点：").append(info.tip()).append('\n');
        }
        if (!info.existingWords().isEmpty()) {
            sb.append("已有例词（不要重复）：").append(String.join("、", info.existingWords())).append('\n');
        }
        sb.append('\n').append("请再推荐 ").append(wanted).append(" 个包含 /")
                .append(info.symbol()).append("/ 的高频英语单词，按约定的 JSON 格式输出。");
        return sb.toString();
    }

    private List<GeneratedWord> parse(String content, int wanted, List<String> existingWords) {
        JsonNode root;
        try {
            root = mapper.readTree(content);
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI 返回的内容无法解析，请重试");
        }
        JsonNode array = root.isArray() ? root : root.path("words");
        if (!array.isArray()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI 返回的格式不对，请重试");
        }

        Set<String> seen = new LinkedHashSet<>();
        for (String existing : existingWords) {
            if (existing != null) {
                seen.add(existing.trim().toLowerCase());
            }
        }
        List<GeneratedWord> result = new ArrayList<>();
        for (JsonNode node : array) {
            String word = clip(node.path("word").asText(""), 64);
            String ipa = clip(node.path("ipa").asText(""), 64);
            String zh = clip(node.path("zh").asText(""), 120);
            String note = clip(node.path("note").asText(""), 200);
            if (word.isEmpty() || ipa.isEmpty() || zh.isEmpty() || !seen.add(word.toLowerCase())) {
                continue;
            }
            result.add(new GeneratedWord(word, ipa, zh, note));
            if (result.size() >= wanted) {
                break;
            }
        }
        if (result.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI 没有生成有效单词，请重试");
        }
        return result;
    }

    private static String clip(String value, int max) {
        String trimmed = value == null ? "" : value.trim();
        return trimmed.length() > max ? trimmed.substring(0, max) : trimmed;
    }
}
