# «Кирпич» 1.7.2 — TOTP-защита админки, модель угроз и устойчивость тестов

**Дата выпуска:** 02.01.2027  
**Релиз:** тег `v1.7.2` → commit `b4320b443a22b5fe801effb98012a01cfa793a5e`  
**CI:** run `52931645215` (main) — success; **Release:** run `52931670122` — success (GitHub OIDC/Sigstore-аттестация)  
**Деплой:** stamp `20270102-175322`; MFA на боевом сервере включена в тот же день  
**Финальный чек-лист:** [final-checklist-1.7.2.md](final-checklist-1.7.2.md)

Финальные артефакты — скачанные из Release run `52931670122` и проверенные `gh attestation verify`:

- `Кирпич.exe` — SHA-256 `26397d5f275540c6f20f8af491beb04d8eb49bcabc2ea531af5781d04f1d7ae4`; самопроверка CI-сборки: `ok=true, collectionsOk=true, playingOk=true, overOk=true, pause=true:playing`;
- `Кирпич-v1.7.2.zip` — SHA-256 `fb5710956c5116872064fc657e965f35021f0fda4b662e113ce52fab2ff3cc4c`;
- `SHA256SUMS.txt`, `sbom.cdx.json`, `provenance.json` — из того же артефакта; provenance: `gitCommit=b4320b4…`, `gitDirty=no`, `isAttested=false`.

## 1. Что сделано

| Что | Как реализовано | Проверка |
|---|---|---|
| **TOTP-двухфакторная защита админки** | `ADMIN_TOTP_SECRET` включает TOTP (SHA1, 6 цифр, 30 с, окно ±1 шаг). Вход требует пароль и код; использованный шаг сохраняется в `data/totp-last-step.json` и повторно не принимается. | `tests/mfa.mjs`: RFC 6238 test vector, вход без/с неверным/с верным кодом, отказ повтору, persist шага, браузерный вход |
| **Закрытие обхода MFA через Bearer** | При включённом TOTP `Authorization: Bearer <ADMIN_KEY>` больше не принимается. Для автоматизации — отдельный `ADMIN_API_TOKEN` (в production пока не задан, значение по умолчанию отсутствует). | `tests/mfa.mjs`: Bearer с `ADMIN_KEY` → 401, с `ADMIN_API_TOKEN` → 200 |
| **UI входа** | Дашборд запрашивает `/api/session`; при `totpRequired:true` показывает обязательное поле «Код из приложения-аутентификатора», передаёт код в `/api/login`, обновляет сообщение об ошибке. | `tests/mfa.mjs`: поле видно и обязательно, браузерный вход с паролем и кодом открывает дашборд |
| **Включение на production** | Сгенерирован секрет, добавлен только в `/etc/kirpich-analytics/kirpich.env` (root:kirpich, 640) и локальный игнорируемый env; пароль и секрет не попали в git. Файл подключения для владельца — `deploy/server/kirpich-mfa-enroll.txt` (gitignored). | `/api/session` → `totpRequired:true`; production login с паролем+TOTP → 200, `/api/stats` с сессией → 200, logout → 200; Bearer `ADMIN_KEY` → 401 |
| **Модель угроз и инциденты** | Добавлены [THREAT_MODEL.md](../../THREAT_MODEL.md), раздел реагирования/ротации в [SECURITY.md](../../SECURITY.md), инструкция TOTP в [deploy/server/README.md](../../deploy/server/README.md). | Документы в репозитории; секреты в них не приводятся |
| **Стабильность E2E** | `mobile-audio` больше не полагается только на фиксированную задержку 550 мс: ждёт перехода `AudioContext` в `running` (до 2.5 с) после первого touch; `progress` уже завершает полёт детерминированно. | Полный локальный набор — **15/15 PASS**, включая `mfa` и `mobile-audio` |
| **Версия 1.7.2** | Обновлены `index.html`, `analytics-config.js`, `desktop/src/Program.cs`, `release/guide.txt`, `README.md`, тесты версии. | CI run `52931645215`/Release `52931670122` — success; live `site-live` 15/15, версия на сайте 1.7.2 |

## 2. Важно владельцу

- **Вход в админку теперь:** пароль администратора + 6-значный код из приложения-аутентификатора.
- **Файл подключения:** `deploy/server/kirpich-mfa-enroll.txt` (в `.gitignore`). В нём секрет и `otpauth://` URI. Перенесите секрет в менеджер паролей и удалите локальный файл после привязки аутентификатора.
- **Если устройство потеряно:** по SSH удалите строку `ADMIN_TOTP_SECRET=…` из `/etc/kirpich-analytics/kirpich.env` и выполните `systemctl restart kirpich-analytics`. Вход снова будет по паролю; затем можно завести новый секрет.
- **Скрипты:** `Authorization: Bearer <ADMIN_KEY>` при включённом TOTP не работает. Задайте отдельный `ADMIN_API_TOKEN` в env и используйте его только для машинных запросов; не переиспользуйте пароль.

## 3. Проверки

- Локально: **15/15** наборов (`archive-maintenance`, `privacy-a11y`, `mfa`, `interactions`, `music`, `mobile-audio`, `mobile`, `progress`, `shop`, `menu-return`, `web-game`, `playthrough`, `analytics`, `site-auth`, `visual`).
- Боевой сайт: **15/15** (`tests/site-live.mjs`; файлы совпали по SHA-256, версия 1.7.2, диалог данных, мастерская, полёт, privacy/accessibility — 200).
- Аттестация GitHub: exit 0 для exe/zip/SBOM/provenance; CI-собранный `.exe` прошёл самопроверку.
- Production MFA: `totpRequired:true`, вход с TOTP успешен, сессия открывает `/api/stats`, logout отработал, Bearer с паролем — 401.
- Axe-core: **0 violations в 15 состояниях** (прогон 31.12.2026 на игровом UI 1.7.1; в 1.7.2 игровой UI не менялся, кроме строки версии).

## 4. Что осталось

См. [final-checklist-1.7.2.md](final-checklist-1.7.2.md). Главное:

- **P1:** внешняя юридическая проверка согласия/политики; Authenticode-подпись `.exe`; полная невизуальная доступность и право на заявление о WCAG 2.2 AA.
- **P2:** WAF/распределённые лимиты и бэкап/ротация JSONL; MFA-восстановление/резервные коды и ограничение распределённого перебора; менеджер секретов и проверенная ротация; реальные устройства; независимое ревью, подписанные коммиты, SAST/SCA и учебное восстановление.
- **P3:** мобильные подписи 10–11 px/визуальный крестик; остаточная таймингозависимость E2E; строгий SLSA L2/L3; внешние журналы Cloudflare/Telegram; два дополнительных GitHub-сканирования.

**Честный вывод:** MFA-контур админки закрыт и включён на production; обход через Bearer с паролем устранён. Полного закрытия аудита нет: три P1 требуют внешних ресурсов и/или отдельного продуктного решения по невизуальной доступности.
