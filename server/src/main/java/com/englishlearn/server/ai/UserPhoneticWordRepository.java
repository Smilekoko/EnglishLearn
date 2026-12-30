package com.englishlearn.server.ai;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserPhoneticWordRepository extends JpaRepository<UserPhoneticWord, Long> {

    List<UserPhoneticWord> findByUserIdAndPhoneticTypeAndSlugOrderByCreatedAtAsc(
            Long userId, String phoneticType, String slug);

    Optional<UserPhoneticWord> findByIdAndUserId(Long id, Long userId);

    boolean existsByUserIdAndPhoneticTypeAndSlugAndWordIgnoreCase(
            Long userId, String phoneticType, String slug, String word);
}
