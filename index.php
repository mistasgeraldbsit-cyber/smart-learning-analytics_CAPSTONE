<?php
declare(strict_types=1);

require __DIR__ . '/db.php';

ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
session_name('PLMUNSESSID');
session_set_cookie_params([
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
]);
session_start();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

final class ApiException extends RuntimeException
{
    public int $status;

    public function __construct(string $message, int $status)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

function respond(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function inputJson(): array
{
    try {
        $payload = json_decode(file_get_contents('php://input'), true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        throw new ApiException('Request body must be valid JSON.', 400);
    }
    if (!is_array($payload)) {
        throw new ApiException('Request body must be a JSON object.', 400);
    }
    return $payload;
}

function requireMethod(string $expected): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== $expected) {
        header('Allow: ' . $expected);
        throw new ApiException('Method not allowed.', 405);
    }
}

function requireCsrf(): void
{
    $provided = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    $expected = (string) ($_SESSION['csrf_token'] ?? '');
    if ($expected === '' || !hash_equals($expected, $provided)) {
        throw new ApiException('Your session expired. Reload the page and sign in again.', 403);
    }
}

function requireUser(): array
{
    $user = $_SESSION['user'] ?? null;
    if (!is_array($user) || !isset($user['role'])) {
        throw new ApiException('Please sign in again.', 401);
    }
    return $user;
}

function requireStaff(): array
{
    $user = requireUser();
    if (!in_array($user['role'], ['administrator', 'faculty'], true)) {
        throw new ApiException('Only staff can manage student records.', 403);
    }
    return $user;
}

function publicUser(array $row): array
{
    return [
        'role' => $row['role'],
        'email' => $row['email'],
        'studentId' => $row['student_id'],
    ];
}

function validText(mixed $value, int $maxLength): bool
{
    return is_string($value) && trim($value) !== '' && textLength(trim($value)) <= $maxLength;
}

function validOptionalText(mixed $value, int $maxLength): bool
{
    return is_string($value) && textLength(trim($value)) <= $maxLength;
}

function textLength(string $value): int
{
    $length = preg_match_all('/./us', $value, $matches);
    if ($length === false) {
        throw new ApiException('Text must be valid UTF-8.', 400);
    }
    return $length;
}

if (!isset($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

try {
    $action = (string) ($_GET['action'] ?? '');

    if ($action === 'bootstrap') {
        requireMethod('GET');
        database()->query('SELECT 1');
        respond([
            'user' => $_SESSION['user'] ?? null,
            'csrfToken' => $_SESSION['csrf_token'],
        ]);
    }

    if ($action === 'login') {
        requireMethod('POST');
        requireCsrf();
        $input = inputJson();
        $role = (string) ($input['role'] ?? '');
        $identifier = trim((string) ($input['identifier'] ?? ''));
        $password = (string) ($input['password'] ?? '');
        if (!in_array($role, ['administrator', 'faculty', 'student'], true) ||
            $identifier === '' || $password === '') {
            throw new ApiException('Enter your account details and select your role.', 400);
        }

        $column = $role === 'student' ? 'student_id' : 'email';
        $normalizedIdentifier = $role === 'student' ? $identifier : strtolower($identifier);
        $statement = database()->prepare(
            "SELECT id, role, email, student_id, password_hash
             FROM users WHERE role = :role AND {$column} = :identifier LIMIT 1"
        );
        $statement->execute(['role' => $role, 'identifier' => $normalizedIdentifier]);
        $account = $statement->fetch();
        if (!$account || !password_verify($password, $account['password_hash'])) {
            throw new ApiException('Account or password is incorrect.', 401);
        }

        session_regenerate_id(true);
        $_SESSION['user'] = [
            'id' => (int) $account['id'],
            'role' => $account['role'],
            'email' => $account['email'],
            'studentId' => $account['student_id'],
        ];
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        respond(['user' => $_SESSION['user'], 'csrfToken' => $_SESSION['csrf_token']]);
    }

    if ($action === 'logout') {
        requireMethod('POST');
        requireCsrf();
        session_regenerate_id(true);
        $_SESSION = ['csrf_token' => bin2hex(random_bytes(32))];
        respond(['ok' => true, 'csrfToken' => $_SESSION['csrf_token']]);
    }

    if ($action === 'students') {
        requireMethod('GET');
        $user = requireUser();
        if ($user['role'] === 'student') {
            $statement = database()->prepare('SELECT record_json FROM students WHERE student_id = :student_id');
            $statement->execute(['student_id' => $user['studentId']]);
        } else {
            $statement = database()->query('SELECT record_json FROM students ORDER BY created_at, student_id');
        }
        $records = [];
        foreach ($statement->fetchAll() as $row) {
            $record = json_decode($row['record_json'], true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($record)) {
                throw new RuntimeException('A saved student record is not a JSON object.');
            }
            $records[] = $record;
        }
        respond(['students' => $records]);
    }

    if ($action === 'accounts') {
        requireMethod('GET');
        requireStaff();
        $statement = database()->query(
            'SELECT role, email, student_id FROM users ORDER BY role, email, student_id'
        );
        $accounts = array_map('publicUser', $statement->fetchAll());
        respond(['accounts' => $accounts]);
    }

    if ($action === 'save-student') {
        requireMethod('POST');
        requireCsrf();
        requireStaff();
        $input = inputJson();
        $record = $input['record'] ?? null;
        $isEditing = ($input['isEditing'] ?? false) === true;
        if (!is_array($record) ||
            !validText($record['id'] ?? null, 24) ||
            !validText($record['name'] ?? null, 80) ||
            !validText($record['program'] ?? null, 200) ||
            !validText($record['year'] ?? null, 20) ||
            !validOptionalText($record['section'] ?? '', 40)) {
            throw new ApiException('Enter a valid student ID, name, program, year, and section.', 400);
        }

        $studentId = trim($record['id']);
        $record['id'] = $studentId;
        $encodedRecord = json_encode($record, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $password = $input['password'] ?? null;
        $connection = database();
        $connection->beginTransaction();
        try {
            $existing = $connection->prepare('SELECT student_id FROM students WHERE student_id = :student_id');
            $existing->execute(['student_id' => $studentId]);
            $alreadyExists = (bool) $existing->fetchColumn();
            if ($isEditing && !$alreadyExists) {
                throw new ApiException('That student record no longer exists. Reload the page.', 404);
            }
            if (!$isEditing && $alreadyExists) {
                throw new ApiException('That student ID already exists. Reload the page.', 409);
            }
            if (!$isEditing && (!is_string($password) || strlen($password) < 8 || strlen($password) > 128)) {
                throw new ApiException('A student account password of at least 8 characters is required.', 400);
            }

            if ($isEditing) {
                $save = $connection->prepare(
                    'UPDATE students SET record_json = :record_json WHERE student_id = :student_id'
                );
            } else {
                $save = $connection->prepare(
                    'INSERT INTO students (student_id, record_json) VALUES (:student_id, :record_json)'
                );
            }
            $save->execute(['student_id' => $studentId, 'record_json' => $encodedRecord]);

            $createdAccount = null;
            if (!$isEditing) {
                $createAccount = $connection->prepare(
                    "INSERT INTO users (role, student_id, password_hash)
                     VALUES ('student', :student_id, :password_hash)"
                );
                $createAccount->execute([
                    'student_id' => $studentId,
                    'password_hash' => password_hash($password, PASSWORD_DEFAULT),
                ]);
                $createdAccount = ['role' => 'student', 'email' => null, 'studentId' => $studentId];
            }
            $connection->commit();
            respond(['student' => $record, 'createdAccount' => $createdAccount]);
        } catch (Throwable $error) {
            if ($connection->inTransaction()) {
                $connection->rollBack();
            }
            throw $error;
        }
    }

    if ($action === 'delete-student') {
        requireMethod('POST');
        requireCsrf();
        requireStaff();
        $input = inputJson();
        $studentId = trim((string) ($input['studentId'] ?? ''));
        if ($studentId === '' || strlen($studentId) > 24) {
            throw new ApiException('Enter a valid student ID.', 400);
        }
        $statement = database()->prepare('DELETE FROM students WHERE student_id = :student_id');
        $statement->execute(['student_id' => $studentId]);
        if ($statement->rowCount() === 0) {
            throw new ApiException('That student record no longer exists. Reload the page.', 404);
        }
        respond(['ok' => true]);
    }

    if ($action === 'update-password') {
        requireMethod('POST');
        requireCsrf();
        requireStaff();
        $input = inputJson();
        $studentId = trim((string) ($input['studentId'] ?? ''));
        $password = $input['password'] ?? null;
        if ($studentId === '' || strlen($studentId) > 24 ||
            !is_string($password) || strlen($password) < 8 || strlen($password) > 128) {
            throw new ApiException('Enter a valid student ID and a password of at least 8 characters.', 400);
        }
        $statement = database()->prepare(
            "UPDATE users SET password_hash = :password_hash
             WHERE role = 'student' AND student_id = :student_id"
        );
        $statement->execute([
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
            'student_id' => $studentId,
        ]);
        if ($statement->rowCount() === 0) {
            throw new ApiException('That student account could not be found.', 404);
        }
        respond(['ok' => true]);
    }

    if ($action === 'create-faculty') {
        requireMethod('POST');
        requireCsrf();
        $user = requireUser();
        if ($user['role'] !== 'administrator') {
            throw new ApiException('Only an administrator can create faculty accounts.', 403);
        }
        $input = inputJson();
        $email = strtolower(trim((string) ($input['email'] ?? '')));
        $password = $input['password'] ?? null;
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) ||
            !is_string($password) || strlen($password) < 12 || strlen($password) > 128) {
            throw new ApiException('Enter a valid email and a password of at least 12 characters.', 400);
        }
        $statement = database()->prepare(
            "INSERT INTO users (role, email, password_hash)
             VALUES ('faculty', :email, :password_hash)"
        );
        $statement->execute([
            'email' => $email,
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
        ]);
        respond(['account' => ['role' => 'faculty', 'email' => $email, 'studentId' => null]]);
    }

    throw new ApiException('Unknown API action.', 404);
} catch (ApiException $error) {
    respond(['error' => $error->getMessage()], $error->status);
} catch (PDOException $error) {
    error_log('Database request failed: ' . $error->getMessage());
    if ($error->getCode() === '23000') {
        respond(['error' => 'That email or student number is already in use.'], 409);
    }
    respond(['error' => 'The database request failed. Check the XAMPP and database setup.'], 500);
} catch (Throwable $error) {
    error_log('API request failed: ' . $error->getMessage());
    respond(['error' => 'The server could not complete the request. Check the PHP error log.'], 500);
}
