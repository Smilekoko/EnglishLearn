package com.englishlearn.server.settings;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserAiCredentialRepository extends JpaRepository<UserAiCredential, Long> {

    Optional<UserAiCredential> findByUserIdAndProvider(Long userId, String provider);
}
