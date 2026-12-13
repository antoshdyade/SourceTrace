# Production Deployment Guide: cPanel & Webmin / Virtualmin

VeriCite Integrity can be deployed in production in two ways:
1. **Apache + PHP 8.2+ + MySQL 8.0+ (`php-blueprint/`)** — Ideal for shared/VPS cPanel & Virtualmin servers.
2. **Node.js 20+ Express + React Build (`server.ts` + `dist/`)** — Ideal for VPS servers running cPanel Application Manager (Phusion Passenger) or Webmin + PM2 + Apache Reverse Proxy.

---

## Option A: Deploying on cPanel (Shared Hosting or VPS)

### 1. Server Requirements in cPanel
- **MultiPHP Manager**: Set domain PHP version to **PHP 8.2** or **PHP 8.3**.
- **PHP Extensions (Select PHP Version / EasyApache 4)**: Enable `pdo_mysql`, `fileinfo`, `zip`, `xml`, `dom`, `mbstring`, `intl`, `curl`, `json`.
- **PHP INI Editor**: Set `upload_max_filesize = 50M`, `post_max_size = 55M`, `max_execution_time = 120`, `memory_limit = 512M`.

### 2. Create MySQL 8.0+ / MariaDB Database
1. Open **cPanel -> MySQL Database Wizard**.
2. Create database `vericite_prod` and user `vericite_app` with a strong password. Grant **ALL PRIVILEGES**.
3. Open **cPanel -> phpMyAdmin**, select `vericite_prod`, click **Import**, and upload:
   - First: `php-blueprint/database/schema.sql`
   - Second: `php-blueprint/database/schema_saas_billing.sql`

### 3. Upload Code & Configure Document Root
1. Open **cPanel -> File Manager** (or **Git Version Control**).
2. Place the application folder **above** `public_html` (e.g., `/home/username/vericite-app/`), so `.env`, `src/`, and `uploads/` are never web-accessible.
3. Point your domain or subdomain **Document Root** in **cPanel -> Domains** to `/home/username/vericite-app/public` (or symlink `public_html` to `/home/username/vericite-app/public`).
4. Ensure `uploads/.htaccess` stays inside `/home/username/vericite-app/uploads/` with `Require all denied` and `php_flag engine off`.

### 4. Install PHP Composer Dependencies & Environment
Open **cPanel -> Terminal** (or SSH):
```bash
cd ~/vericite-app
composer require smalot/pdfparser guzzlehttp/guzzle dompdf/dompdf vlucas/phpdotenv
```
Create `/home/username/vericite-app/.env` (chmod `0600`):
```env
APP_ENV=production
APP_URL=https://integrity.yourdomain.com
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=vericite_prod
DB_USERNAME=vericite_app
DB_PASSWORD=YOUR_STRONG_DB_PASSWORD
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
STRIPE_WEBHOOK_SECRET=whsec_...
RAZORPAY_WEBHOOK_SECRET=...
```

### 5. Configure cPanel Cron Jobs (Queue Worker, Billing & GDPR Purge)
Open **cPanel -> Cron Jobs** and add:
- **Every minute** (processes pending PDF/DOCX analysis jobs):
  ```bash
  * * * * * /usr/local/bin/php /home/username/vericite-app/worker/queue_worker.php --once >> /home/username/vericite-app/storage/worker.log 2>&1
  ```
- **Daily at 02:00 AM** (GDPR/FERPA retention purge & overdue invoice dunning):
  ```bash
  0 2 * * * /usr/local/bin/php /home/username/vericite-app/worker/retention_purge.php >> /home/username/vericite-app/storage/purge.log 2>&1
  ```

### 6. SSL Certificate
Open **cPanel -> SSL/TLS Status** and click **Run AutoSSL** so webhooks (Stripe/Razorpay) and file uploads run strictly over HTTPS.

---

## Option B: Deploying on Webmin / Virtualmin (Ubuntu 22.04/24.04 or AlmaLinux)

### 1. Create Virtual Server in Virtualmin
1. Log in to Webmin/Virtualmin (`https://your-server-ip:10000`).
2. Click **Create Virtual Server**: enter domain `integrity.yourdomain.com`, enable **Apache website**, **MySQL database**, and **SSL website**.
3. Set PHP execution mode to **FPM (PHP 8.2+)** under **Server Configuration -> PHP Options**.

### 2. Provision MySQL 8.0 Database & Schemas via Webmin
1. Go to **Webmin -> Servers -> MySQL Database Server** (or run via SSH):
   ```bash
   mysql -u root -p -e "CREATE DATABASE vericite_prod CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
   mysql -u root -p vericite_prod < /home/domainuser/vericite-app/database/schema.sql
   mysql -u root -p vericite_prod < /home/domainuser/vericite-app/database/schema_saas_billing.sql
   ```
2. Tune `/etc/mysql/mysql.conf.d/mysqld.cnf` for shingle lookup performance:
   ```ini
   innodb_buffer_pool_size = 2G
   innodb_ft_min_token_size = 3
   ft_min_word_len = 3
   ```
   Restart MySQL from **Webmin -> System -> Bootup and Shutdown**.

### 3. Configure Apache VirtualHost in Webmin
In **Webmin -> Servers -> Apache Webserver**, edit the VirtualHost for port `443`:
```apache
<VirtualHost *:443>
    ServerName integrity.yourdomain.com
    DocumentRoot /home/domainuser/vericite-app/public

    <Directory /home/domainuser/vericite-app/public>
        AllowOverride All
        Require all granted
    </Directory>

    <Directory /home/domainuser/vericite-app/uploads>
        Require all denied
        php_flag engine off
    </Directory>

    SSLEngine on
    SSLCertificateFile /home/domainuser/ssl.cert
    SSLCertificateKeyFile /home/domainuser/ssl.key
</VirtualHost>
```
Enable `mod_rewrite` and `mod_headers` (`a2enmod rewrite headers && systemctl reload apache2`).

### 4. Background Queue Daemon (Supervisor / Systemd via Webmin)
In **Webmin -> System -> Bootup and Shutdown -> Create a new systemd service**:
- Service Name: `vericite-worker`
- ExecStart: `/usr/bin/php /home/domainuser/vericite-app/worker/queue_worker.php`
- Restart: `always`

### 5. Let's Encrypt SSL in Virtualmin
Go to **Server Configuration -> SSL Certificate -> Let's Encrypt** and click **Request Certificate**.

---

## Option C: Deploying the Node.js + React Full-Stack App Directly on Webmin or cPanel

If you prefer running the exact TypeScript/Express + React application (`server.ts` + `dist/`) instead of PHP:
1. Build the production bundle:
   ```bash
   npm install
   npm run build
   ```
2. **On cPanel**: Open **Application Manager** -> Register Application (`NODE_ENV=production`, Startup File: `server.ts` via `tsx` or compiled `server.js`, set `GEMINI_API_KEY` in Environment Variables).
3. **On Webmin**: Run under **PM2** on port `3000`:
   ```bash
   npm install -g pm2
   NODE_ENV=production GEMINI_API_KEY=your_key pm2 start "npx tsx server.ts" --name vericite-saas
   pm2 save && pm2 startup
   ```
   Then in **Webmin -> Apache Webserver**, add a reverse proxy to `http://127.0.0.1:3000`:
   ```apache
   ProxyPreserveHost On
   ProxyPass / http://127.0.0.1:3000/
   ProxyPassReverse / http://127.0.0.1:3000/
   ```
