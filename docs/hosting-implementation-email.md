# Email draft: Technical specification for two-domain VPS hosting

**Subject:** Technical implementation request — `trf.org.tn` WordPress + `rowingevents.tn` TRF Portal

Dear [Company / Contact name],

We are requesting a complete, secure production setup for two independent websites hosted on one OVHcloud VPS:

- **`trf.org.tn`** — the Tunisian Rowing Federation information website, running WordPress.
- **`rowingevents.tn`** — the TRF Portal event-management platform, running its React/Vite frontend and Node.js/Express backend, with MongoDB Atlas as its database.

Please use the target architecture and implementation sequence below as the basis for your quotation and work. The two domains will share the VPS public IP, but must be routed by separate Nginx virtual hosts and isolated by separate Linux service accounts, application files, logs, and databases. Before any production migration, please confirm the discovery items at the end of this email and agree a rollback window with us.

## Target configuration

```text
Visitors
  ├─ trf.org.tn / www.trf.org.tn
  │    └─ DNS → OVH VPS → Nginx virtual host → PHP-FPM → WordPress
  │                                      └────→ local MariaDB/MySQL (WordPress only)
  └─ rowingevents.tn / www.rowingevents.tn
       └─ DNS → same OVH VPS → Nginx virtual host
                                  ├─ serves Vite frontend build and SPA routes
                                  ├─ /api/ → Node/Express on 127.0.0.1:5000
                                  └─ /uploads/ → Node/Express on 127.0.0.1:5000
                                                   └→ MongoDB Atlas over TLS
```

### VPS sizing and platform

The current OVH control-panel screenshot shows a VPS-2 2026 with **6 vCores, 12 GB RAM, and 100 GB storage**, hostname `vps-f01233f6.vps.ovh.net`, public IPv4 `91.134.138.25`, and IPv6 `2001:41d0:305:2100::1:1357`. Please verify the addresses and plan in OVH before relying on them.

Use the latest **Ubuntu LTS** image that OVH currently supports and that has compatible packages for the required stack. The screenshot labels its Ubuntu 24.04 image “deprecated”; this is an OVH image/template status and does not by itself mean Ubuntu 24.04 has reached end of security support. Canonical currently lists Ubuntu 24.04 LTS standard security maintenance through May 2029 and Ubuntu 26.04 LTS through May 2031. Prefer Ubuntu 26.04 LTS if OVH offers it as a supported production image and the complete application stack passes staging tests; otherwise Ubuntu 24.04 LTS is an acceptable supported fallback. Please confirm the chosen image and support lifecycle in writing. Do not reinstall the existing server or change its OS without our approval and verified backups.

The 6-vCore / 12-GB / 100-GB VPS is the requested starting point, not a capacity guarantee. Measure current WordPress files/database, MERN uploads, traffic, and free disk before confirming it can host both sites. Keep database and application logs on the VPS, but put backups off-server. Alert us before disk usage reaches 80%; propose storage or VPS scaling if measured growth makes this likely.

### Software versions and isolation

- **Nginx:** current supported stable package from the chosen Ubuntu LTS. It is the only public web entry point.
- **WordPress:** current stable WordPress release, with a PHP version supported by WordPress and the active theme/plugins. Prefer PHP 8.4 or newer; test the complete site on PHP 8.5 before selecting it as production default. Use **MariaDB 10.11+ or MySQL 8.4+**, as supported by WordPress and available from the chosen OS repositories.
- **TRF Portal:** a supported Node.js LTS release. Node.js 26 is LTS as of this request; use it only after building and smoke-testing the checked-in application dependencies on that version. If compatibility issues are found, use another supported LTS (such as Node.js 24) and document the pin and upgrade plan. Do not use an EOL or non-LTS/current-only runtime in production.
- **Process management:** PM2 under a non-root `trfportal` service/deploy account, registered with systemd for restart after reboot. Run the production server with Node directly under PM2, not with the development `nodemon` command.
- **Database separation:** WordPress gets its own MariaDB/MySQL database and restricted DB account. The MERN application continues to use MongoDB Atlas with a dedicated least-privilege database user. Do not run MongoDB locally or expose MariaDB/MySQL to the internet.
- **Filesystem/service separation:** use distinct site roots and service identities (for example `trfwp` for the WordPress PHP-FPM pool and `trfportal` for the application). Do not use `777` permissions or one shared writable account for both sites. Keep `.env`, WordPress configuration, database dumps, and backups out of publicly served directories.

## Implementation sequence

### 1. Inventory, backup, and safe change plan

1. Inspect the VPS and record OS/kernel, resource and disk use, DNS records, firewall rules, Nginx configuration, active certificates, PM2/systemd services, WordPress files/database, MERN files/uploads, MongoDB Atlas settings, and deployment procedure.
2. Confirm whether WordPress is already on this VPS or needs to be migrated from another host. Identify its database size, uploads size, PHP requirements, plugins/themes, mail delivery, and any special cron jobs.
3. Before any file replacement, migration, DNS change, or OS rebuild, create and verify:
   - a consistent WordPress database dump and complete files backup, including media and configuration;
   - a backup of the MERN `backend/uploads` directory and deployment/environment configuration, with secrets handled separately;
   - confirmation of MongoDB Atlas backup/restore coverage;
   - copies of current Nginx, firewall, service, and DNS settings.
4. Store encrypted backups off the VPS in a separate account/provider. Proposed baseline: daily backups retained 30 days, weekly backups retained 12 weeks, and a documented restore test before cutover. Confirm storage cost and retention with us.
5. Provide the cutover plan, expected downtime, DNS TTL/propagation plan, verification checklist, and rollback steps. Keep the existing live site intact until the new configuration has passed acceptance testing.

### 2. Install and secure the operating system

1. Provision/confirm the approved Ubuntu LTS image; apply security updates and configure time synchronization (UTC).
2. Create named administrator and separate deployment/service users. Install SSH public keys, test a second SSH session, then disable direct root SSH and password SSH where OVH recovery access remains available. Restrict SSH to approved source IPs where practical; document the recovery path.
3. Configure the OVH network firewall and host firewall consistently:
   - allow inbound TCP 80 and 443 publicly;
   - allow TCP 22 only from approved administration IPs where feasible;
   - do not allow public inbound connections to Node port 5000, PHP-FPM, MariaDB/MySQL, or MongoDB;
   - apply equivalent IPv6 rules if IPv6 is enabled.
4. Enable unattended security updates with a controlled reboot/notification policy. Configure log rotation, disk/resource monitoring, and brute-force protection for SSH. Record who receives alerts and who is responsible for response.
5. Do not change email hosting as part of this deployment. Preserve all existing MX, SPF, DKIM, DMARC, and mail-provider DNS records.

### 3. Install runtimes and create isolated site areas

1. Install Nginx, the chosen supported Node.js LTS, npm, PM2, PHP-FPM, and the WordPress-required PHP extensions from trusted, maintained sources. Pin/document the Node major and system package sources.
2. Install MariaDB/MySQL only for WordPress. Bind it to localhost, enable local-only access, create one database and one non-admin DB user for WordPress, and use a strong unique password delivered securely.
3. Create distinct roots, for example:
   - WordPress: `/var/www/trf.org.tn/public`
   - TRF Portal release/application: `/var/www/rowingevents.tn`
   - MERN persistent uploads: `/var/www/rowingevents.tn/backend/uploads` (or a separately documented persistent data path)
4. Ensure deploys cannot overwrite uploads, `.env`, WordPress configuration, or backups. Use least-privilege ownership and permissions; allow PHP write access only to the WordPress directories/features that need it.
5. Set PHP-FPM pool limits based on measured worker memory and leave memory headroom for the OS, Nginx, MariaDB, and Node. Configure PHP upload/post limits to match approved WordPress needs. Do not assume the VPS can safely run unlimited PHP workers.

### 4. Configure DNS, Nginx, and HTTPS

1. Confirm control of both domains and record current DNS before edits. After the VPS IPv4 is verified, create A records for the apex and `www` names:
   - `trf.org.tn`, `www.trf.org.tn`
   - `rowingevents.tn`, `www.rowingevents.tn`
   All four should resolve to the VPS IPv4. Preserve all mail-related records.
2. Configure separate Nginx `server` blocks for the WordPress names and the Portal names. Set an explicit default server that rejects unknown hostnames rather than serving either site by default.
3. Choose the apex hostname as canonical unless we agree otherwise. Redirect each `www` hostname to its matching apex using HTTPS, and redirect HTTP to HTTPS.
4. Obtain separate automatically-renewed TLS certificates for `trf.org.tn` + `www.trf.org.tn` and `rowingevents.tn` + `www.rowingevents.tn` using Certbot's Nginx integration or an equivalent managed ACME client. Test renewal (`certbot renew --dry-run` when Certbot is used). Enable HSTS only after both HTTPS sites and redirects are verified; do not preload or include subdomains without separate approval.
5. Configure IPv6 Nginx listeners and firewall rules, then publish AAAA records only after both domains pass DNS, HTTP, HTTPS, and certificate checks over IPv6. If IPv6 is not fully configured, do not publish AAAA records.
6. Configure appropriate request-size and proxy timeouts for the real application workload. The Portal currently enforces a **10 MB maximum uploaded file size**; Nginx must not set a lower limit. Avoid cache rules that could cache authenticated/API responses.

### 5. Configure `trf.org.tn` WordPress

1. Install the current WordPress release from WordPress.org or migrate the verified site backup. Preserve content, media, URLs/permalinks, themes, required plugins, and SEO behavior.
2. Configure the Nginx WordPress document root and standard WordPress front-controller rewrite. Pass only the required PHP requests to the dedicated `trfwp` PHP-FPM pool; deny access to hidden files, backups, logs, and sensitive configuration files.
3. Configure the WordPress database credentials in `wp-config.php` with restrictive file permissions. Disable dashboard file editing, remove unused themes/plugins, use maintained trusted plugins only, and enable MFA for administrator accounts where supported.
4. Keep WordPress core, PHP, themes, plugins, and OS packages updated under a documented backup-and-rollback process. Test updates on staging or from a verified backup before production changes. Do not disable needed REST, cron, or plugin functionality without testing.
5. Configure HTTPS site URLs, outbound email delivery, scheduled tasks, and any required caching only after the actual site/plugin requirements are confirmed.

### 6. Deploy `rowingevents.tn` TRF Portal

1. Deploy the approved TRF-Portal source and locked dependencies to `/var/www/rowingevents.tn`; build the Vite frontend with the production configuration. Confirm the application starts under the selected Node LTS.
2. Configure Nginx to serve the frontend from `frontend/dist` and return `index.html` for client-side SPA routes. Proxy `/api/` and `/uploads/` to `http://127.0.0.1:5000`, preserving the original path and forwarding the host/client/protocol headers required by Express.
3. Run Express under PM2 as `trf-portal` with systemd startup enabled. The current repository's `backend/server.js` listens on `0.0.0.0:5000`; please either change it to bind to `127.0.0.1` and verify the app, or ensure a tested host firewall rule prevents all public access to port 5000. Prefer loopback binding.
4. Configure production environment variables for the Atlas URI, authentication/JWT secrets, mail provider, and production URLs. Keep secrets out of Git, web roots, shell history, ordinary email, and the handover report. Transfer them only through an agreed password manager/secret-sharing channel.
5. Keep MongoDB Atlas as the app database. Add only the VPS's verified, stable public egress IP to the Atlas project's IP access list; do not allow `0.0.0.0/0`. Use a least-privilege DB user and verify TLS connectivity from the VPS.
6. Preserve `backend/uploads` across deploys and include it in off-site backups. Review the deploy script so it runs as a restricted deployment user, uses lockfile-based installs/builds, visibly fails on errors, validates Nginx before reload, saves the PM2 process list, checks `https://rowingevents.tn/api/health`, and provides rollback to the previous release.
7. Smoke-test public pages, login, API routes, uploads/downloads, exports, email behavior if configured, and the health endpoint before DNS cutover.

### 7. Cutover, monitoring, and sign-off

1. Test both sites using temporary host-file/DNS staging where possible. Then change DNS only after backups and the rollback plan are confirmed.
2. Confirm DNS resolution, certificates, canonical redirects, application functionality, and mail DNS after propagation. Keep the previous host available for the agreed rollback period.
3. Reboot the VPS during the approved window and verify Nginx, PHP-FPM, MariaDB/MySQL, PM2, and the Portal recover correctly.
4. Configure monitoring for HTTPS availability, `https://rowingevents.tn/api/health`, disk space, CPU, memory, service failures, backup jobs, and certificate renewal. Agree alert contacts and support hours.
5. Demonstrate a restore of WordPress and its database, and a restore of the Portal uploads plus the documented Atlas recovery process.
6. Hand over a topology diagram, sanitized Nginx and PHP-FPM configurations, firewall rules, installed version inventory, DNS changes, TLS renewal method, PM2/systemd setup, deploy/rollback steps, backup/restore procedure, monitoring details, and recurring costs. Do not include passwords, private keys, `.env` contents, or database URIs.

## Acceptance criteria

- `https://trf.org.tn` serves the correct WordPress site; `www` redirects to the agreed canonical host.
- `https://rowingevents.tn` serves the Portal; `www` redirects to the agreed canonical host.
- All four hostnames have valid HTTPS certificates and HTTP redirects to HTTPS; certificate renewal is tested.
- WordPress pages, admin login, media, forms, and required plugins work.
- Portal SPA routes, login/key flows, `/api`, `/uploads`, and `https://rowingevents.tn/api/health` work; health returns HTTP 200.
- Port 5000 and database ports are not publicly reachable; only approved public services are exposed.
- A reboot restores all services; off-server backups and restore procedures are verified.
- Existing email DNS records remain unchanged unless separately approved.
- IPv6 is either working and tested on both sites or has no public AAAA records.

## Items to confirm before work starts

Please confirm:

1. Whether this is a fresh VPS build or a migration/reconfiguration of the existing live VPS, and where the current WordPress site is hosted.
2. OVH's supported Ubuntu LTS image available for this VPS, whether you recommend 26.04 or 24.04 for this stack, and the OS/rebuild impact.
3. The four domains' current DNS provider/records, canonical hostname preference, and whether the displayed IPv4/IPv6 are still assigned.
4. WordPress media/database size, required plugins/theme, PHP compatibility, and whether MariaDB or MySQL is preferred.
5. Expected traffic, storage growth, backup retention/storage fees, monitoring fees, maintenance ownership, and support response time.
6. Any required staging site, email service, or compliance/data-residency requirements.

Please identify any deviation from this target architecture before implementation and explain its operational or security impact. Hosting both sites on one VPS is a single point of failure; please price a more resilient alternative separately if our availability requirements call for it.

Kind regards,  
[Your name]  
[Role / Tunisian Rowing Federation]  
[Phone / email]

## Technical references

- [Canonical Ubuntu release lifecycle](https://ubuntu.com/about/release-cycle)
- [WordPress server requirements](https://wordpress.org/about/requirements/)
- [WordPress Hosting Handbook: server environment and PHP recommendations](https://make.wordpress.org/hosting/handbook/server-environment/)
- [WordPress hardening guidance](https://developer.wordpress.org/advanced-administration/security/hardening/)
- [Node.js release status and production guidance](https://nodejs.org/en/about/previous-releases)
- [NGINX virtual server selection](https://nginx.org/en/docs/http/server_names.html)
- [NGINX reverse proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)
- [Certbot user guide and renewal](https://eff-certbot.readthedocs.io/en/stable/using.html)
- [MongoDB Atlas IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/)

---

**Preparation note:** The VPS hostname, plan, IP addresses, and OVH image label come from the supplied control-panel screenshot and must be rechecked before action. The Node/Express port, PM2 process name, deployment path, Atlas use, health endpoint, upload directory, and current `0.0.0.0` bind come from the TRF-Portal repository. The live WordPress installation, DNS zone, Nginx virtual-host files, and OVH-supported image catalog were not available in the repository; the receiving company must confirm them during discovery.
