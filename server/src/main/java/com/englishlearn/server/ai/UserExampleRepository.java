package com.englishlearn.server.ai;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserExampleRepository extends JpaRepository<UserExample, Long> {

    List<UserExample> findByUserIdAndSectionIdOrderByCreatedAtAsc(Long userId, String sectionId);

    Optional<UserExample> findByIdAndUserId(Long id, Long userId);

    boolean existsByUserIdAndSectionIdAndEn(Long userId, String sectionId, String en);
}
