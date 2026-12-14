<?php
declare(strict_types=1);

ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
session_name('PLMUNSESSID');
session_set_cookie_params([
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
]);
session_start();

if (!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    http_response_code(403);
    exit('Run initial administrator setup from the XAMPP computer using localhost.');
}

require __DIR__ . '/db.php';

function escapeHtml(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

if (!isset($_SESSION['setup_token'])) {
    $_SESSION['setup_token'] = bin2hex(random_bytes(32));
}

$message = '';
$isComplete = false;
try {
    $adminCount = (int) database()
        ->query("SELECT COUNT(*) FROM users WHERE role = 'administrator'")
        ->fetchColumn();
    $isComplete = $adminCount > 0;

    if ($_SERVER['REQUEST_METHOD'] === 'POST' && !$isComplete) {
        $token = (string) ($_POST['token'] ?? '');
        if (!hash_equals($_SESSION['setup_token'], $token)) {
            http_response_code(400);
            $message = 'The setup form expired. Reload this page and try again.';
        } else {
            $email = strtolower(trim((string) ($_POST['email'] ?? '')));
            $password = (string) ($_POST['password'] ?? '');
            $confirm = (string) ($_POST['confirm_password'] ?? '');
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $message = 'Enter a valid administrator email address.';
            } elseif (strlen($password) < 12) {
                $message = 'Choose a password with at least 12 characters.';
            } elseif ($password !== $confirm) {
                $message = 'The passwords do not match.';
            } else {
                $insert = database()->prepare(
                    "INSERT INTO users (role, email, password_hash) VALUES ('administrator', :email, :password_hash)"
                );
                $insert->execute([
                    'email' => $email,
                    'password_hash' => password_hash($password, PASSWORD_DEFAULT),
                ]);
                $isComplete = true;
                $message = 'Administrator created. Sign in to the app, then remove api/setup.php.';
            }
        }
    }
} catch (Throwable $error) {
    error_log('Initial administrator setup failed: ' . $error->getMessage());
    http_response_code(500);
    $message = 'Setup could not reach MySQL. Check that Apache and MySQL are running, import database.sql, and copy api/config.example.php to api/config.php.';
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>PLMun Insight setup</title>
  <style>
    body { max-width: 520px; margin: 40px auto; padding: 0 16px; color: #242638; font: 16px/1.5 Arial, sans-serif; }
    label { display: block; margin: 14px 0; }
    input { box-sizing: border-box; width: 100%; margin-top: 5px; padding: 10px; }
    button { padding: 10px 16px; color: white; background: #0b6f3c; border: 0; border-radius: 4px; }
    .message { padding: 10px; background: #f3f5f3; }
  </style>
</head>
<body>
  <h1>Initial administrator setup</h1>
  <p>This page works only on the XAMPP computer and only before an administrator account exists.</p>
  <?php if ($message !== ''): ?><p class="message"><?= escapeHtml($message) ?></p><?php endif; ?>
  <?php if ($isComplete): ?>
    <p>Setup is already complete. Remove <code>api/setup.php</code> from the project folder.</p>
    <p><a href="../index.html">Open the application</a></p>
  <?php else: ?>
    <form method="post">
      <input type="hidden" name="token" value="<?= escapeHtml($_SESSION['setup_token']) ?>">
      <label>Administrator email
        <input type="email" name="email" required maxlength="254" autocomplete="username">
      </label>
      <label>Password (at least 12 characters)
        <input type="password" name="password" required minlength="12" maxlength="128" autocomplete="new-password">
      </label>
      <label>Confirm password
        <input type="password" name="confirm_password" required minlength="12" maxlength="128" autocomplete="new-password">
      </label>
      <button type="submit">Create administrator</button>
    </form>
  <?php endif; ?>
</body>
</html>
