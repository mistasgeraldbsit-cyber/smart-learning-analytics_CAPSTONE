CREATE DATABASE IF NOT EXISTS plmun_insight
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE plmun_insight;

CREATE TABLE IF NOT EXISTS students (
  student_id VARCHAR(24) NOT NULL,
  record_json LONGTEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role ENUM('administrator', 'faculty', 'student') NOT NULL,
  email VARCHAR(254) NULL,
  student_id VARCHAR(24) NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_email_unique (email),
  UNIQUE KEY users_student_id_unique (student_id),
  CONSTRAINT users_student_record_fk
    FOREIGN KEY (student_id) REFERENCES students (student_id) ON DELETE CASCADE
) ENGINE=InnoDB;
