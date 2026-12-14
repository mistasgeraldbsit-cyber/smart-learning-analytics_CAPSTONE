# PLMun Insight with XAMPP

This version uses PHP sessions and a MySQL/MariaDB database. The computer running XAMPP hosts the app; other devices on the same Wi-Fi can connect to it. GitHub Pages does not run PHP, so use the XAMPP address rather than the GitHub Pages link.

## Set up XAMPP

1. Install XAMPP for Windows.
2. Copy the whole project folder to `C:\xampp\htdocs\CAPSONE`. Keep `index.html`, `app.js`, `styles.css`, `assets`, `api`, and `database.sql` together.
3. Open the XAMPP Control Panel and start **Apache** and **MySQL**.
4. Open `http://localhost/phpmyadmin`, choose **Import**, select the project's `database.sql`, and click **Import**.
5. In phpMyAdmin, open the **SQL** tab and create a limited database user. Replace the sample password with your own strong password:

   ```sql
   CREATE USER 'plmun_app'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
   GRANT SELECT, INSERT, UPDATE, DELETE ON plmun_insight.* TO 'plmun_app'@'localhost';
   FLUSH PRIVILEGES;
   ```

6. In File Explorer, copy `api\config.example.php` and name the copy `api\config.php`. Put the same password you chose above in `api\config.php`. Do not upload this local config file to a public repository.
7. On the XAMPP computer, open `http://localhost/CAPSONE/api/setup.php`. Create the first administrator using your own email and a strong password of at least 12 characters. After setup, remove `api\setup.php` from the project folder.
8. Open the app at `http://localhost/CAPSONE/` and sign in as the administrator. The administrator can create individual faculty accounts on the **Accounts** page. Student accounts are created when staff add a student.

Student records and account password hashes are stored in MySQL. Password hashing and role checks run on the PHP server; students can only request their own record, while staff can manage the directory.

## Open it on another device on the same Wi-Fi

1. Keep the XAMPP computer on, connected to the same Wi-Fi, and leave Apache and MySQL running.
2. On the XAMPP computer, open Command Prompt and run `ipconfig`. Find its IPv4 address for the Wi-Fi network (for example, `192.168.1.25`).
3. On the other device, open `http://192.168.1.25/CAPSONE/`, replacing the example address with the XAMPP computer's address.
4. If Windows Firewall asks, allow Apache on **Private networks** only. If the page does not load, check that both devices are on the same network and that Apache is running.

Do not expose XAMPP to the public internet or set up router port forwarding. For public access, use a properly secured PHP/MySQL host with HTTPS and production security configuration.

## Back up the database

In phpMyAdmin, select `plmun_insight`, choose **Export**, and download the SQL backup. Keep backups private because they contain student data and password hashes.

Records previously saved only in browser storage are not automatically imported into MySQL; add them again through the app or create a carefully reviewed migration.

## Security notes

The same-Wi-Fi setup uses plain HTTP, so login passwords and student information are not encrypted while in transit. Use synthetic/test data on a trusted private network only. Use real student information only on an institution-approved, secured server. XAMPP is for local development, not production. Restrict network access, use HTTPS, maintain backups, and have the institution review privacy and security requirements before any real-data deployment.
