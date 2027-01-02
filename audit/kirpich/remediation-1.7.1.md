# «Кирпич» 1.7.1 — приватность архива, согласие и доступность

**Дата выпуска:** 31.12.2026  
**Релиз:** тег `v1.7.1` → commit `38d3d9c03c157b58f07146f672b3fa9783501a86`  
**CI:** run `52924468652` (main) — success; **Release:** run `52924492861` — success, включая GitHub OIDC/Sigstore-аттестацию  
**Деплой на сайт:** stamp `20261231-074332`; сервис `kirpich-analytics` и таймер `kirpich-analytics-archive.timer` активны  
**Финальный чек-лист:** [final-checklist-1.7.1.md](final-checklist-1.7.1.md). **Продолжение:** [remediation-1.7.2.md](remediation-1.7.2.md), [final-checklist-1.7.2.md](final-checklist-1.7.2.md)

Финальные артефакты в `dist/` — скачанные из Release run `52924492861` и проверенные `gh attestation verify`:

- `Кирпич.exe` — SHA-256 `c0205faf84cd086e19dc723ffa1a99c32756a73947ecef71559e45b5b77deb2d`; самопроверка CI-сборки: `ok=True, collectionsOk=True, playingOk=True, overOk=True, pause=true:playing`;
- `Кирпич-v1.7.1.zip` — SHA-256 `f5e25d3c30b41158913a0310ddc4edcaec1fa3640167eb5d2136e252af54ab81`;
- `SHA256SUMS.txt`, `sbom.cdx.json`, `provenance.json` — из того же аттестованного артефакта. В `provenance.json`: `gitCommit=38d3d9c…`, `gitDirty=no`, `isAttested=false` (подписанная аттестация хранится в GitHub).

## 1. Что сделано

| Пункт | Что изменено | Доказательство |
|---|---|---|
| **R-02 старого чек-листа: старый архив с IP/гео/fingerprint** | Архив на сервере обезличен инструментом `tools/analytics-archive-maintenance.mjs`: удалены top-level `net` и legacy-поля профиля; добавлены срок хранения 90 дней, ежедневный systemd-таймер и остановка/подъём сервиса вокруг замены файла. Старый архив до обезличивания уничтожен (`shred -u`), других копий на сервере не найдено. | [archive-sanitization-1.7.1.json](evidence/archive-sanitization-1.7.1.json): было 299 события / 228 159 байт, обезличено 296 событий; после — 299 событий / 97 385 байт, повторный dry-run: `eventsScrubbed: 0`; таймер активен, следующий запуск 01.01.2027 04:20 UTC |
| **Защита от старых клиентов** | `analytics/server.mjs` отбрасывает `net`, IP/гео, GPU, Client Hints, батарею, экран, User-Agent, cookie-метаданные и другие legacy-поля прямо на входе `/collect`; `sanitizeProps` больше не сохраняет их. | `tests/analytics.mjs` и `tests/site-auth.mjs`: события от «старого клиента» с `net`/экраном/UA сохраняются без этих полей; `site-auth` проверяет отсутствие IP/города в `/api/stats` |
| **R-10 старого чек-листа: дашборд, CSV и `/api/health`** | Дашборд показывает только минимальный профиль и игровую статистику; в CSV остались только безопасные колонки; `/api/health` отдаёт `{"ok":true}`; CSP для публичных страниц — `default-src 'none'` + встроенные стили. | `tests/analytics.mjs`, `tests/site-auth.mjs`, `tests/site-live.mjs`: проверяют отсутствие IP/гео/старых колонок и лишних полей health |
| **Согласие, cookie и политика** | Собственные analytics-cookie живут 90 дней и очищаются при отключении статистики (и при загрузке с выключенной статистикой); при отключении очищаются очередь и cookie. Добавлены публичные `/privacy/` и `/accessibility/`, а в меню игры — диалог «о данных» с понятным составом данных, сроком 90 дней и ссылками. | `analytics.js`; `legal/privacy.html`, `legal/accessibility.html`; `tests/analytics.mjs` (cookie создаются после opt-in и исчезают после отказа), `tests/privacy-a11y.mjs`; живые страницы 200 |
| **Доступность** | Вкладки мастерской — полный ARIA Tabs: `aria-controls`, `aria-labelledby`, roving tabindex, стрелки ←/→, Home/End. Диалог «о данных» — модальный dialog с focus-trap и возвратом фокуса; фокус ставится после кадра, чтобы не теряться во время CSS-перехода. | `tests/privacy-a11y.mjs`; axe-core: **0 violations в 15 состояниях** desktop/mobile, включая диалог «о данных» (`evidence/a11y-run-1.7.1.log`, `evidence/axe-all.json`) |
| **Админ-сессии** | Галочка «Запомнить меня на 30 дней» выключена по умолчанию; без неё токен живёт 12 часов, с галочкой — 30 дней. | `analytics/server.mjs`, `analytics/dashboard.html`, `tests/site-auth.mjs` |
| **Ссылки из приложения** | WebView2 обрабатывает `NewWindowRequested` только для `https://kirpich.zakenl2valakas.xyz/…` и открывает системный браузер; навигация внутри приложения на внешние адреса по-прежнему запрещена. | `desktop/src/Program.cs`; сборка и самопроверка `.exe` |
| **Репозиторий** | Включены Dependabot security updates. Дополнительные `secret_scanning_non_provider_patterns` и `secret_scanning_validity_checks` GitHub включить не дал: API вернул успешный ответ, но состояние осталось `disabled`. | GitHub API, 31.12.2026 |

## 2. Проверки

- Полный локальный набор: **14/14 PASS** (`archive-maintenance`, `privacy-a11y`, `interactions`, `music`, `mobile-audio`, `mobile`, `progress`, `shop`, `menu-return`, `web-game`, `playthrough`, `analytics`, `site-auth`, `visual`).
- Боевой сайт: **15/15 PASS** (`tests/site-live.mjs`): SHA-256 пяти файлов совпал с локальными, версия 1.7.1, диалог «о данных» работает, мастерская и полёт работают, `/privacy/` и `/accessibility/` — 200, health — только `ok`.
- Аттестация: `gh attestation verify` — exit 0 для `Кирпич.exe`, `Кирпич-v1.7.1.zip`, `sbom.cdx.json`, `provenance.json`.
- CI-собранный `.exe` прошёл самопроверку (см. выше).
- `gitDirty=no` в провенансе; сборка/релиз выполнены GitHub Actions, а не локально.

## 3. Что осталось

Актуальный реестр — в [final-checklist-1.7.1.md](final-checklist-1.7.1.md). Главное:

- **P1:** внешняя юридическая проверка согласия/политики (юрист не заменяется агентом); Authenticode-сертификат и подпись `.exe`; полная невизуальная доступность и право на заявление о WCAG 2.2 AA.
- **P2:** WAF/распределённые лимиты и бэкап/ротация JSONL; MFA и распределённая защита входа админки; хранение/ротация эксплуатационных секретов; реальные iPhone/Safari, Android Chrome, Firefox; зрелость процесса (независимое ревью, подписанные коммиты, threat model, SAST, учебное восстановление).
- **P3:** мобильные подписи 10–11 px и визуальный крестик 25×25; остаточная таймингозависимость E2E; строгий SLSA L2/L3 и воспроизводимость; внешние журналы Cloudflare/старые Telegram-сообщения не проверялись; два дополнительных GitHub-сканирования остаются выключенными.

**Честный вывод:** техническая часть P1 по данным закрыта: архив обезличен, retention работает, сервер и дашборд больше не принимают и не показывают IP/гео/fingerprint. Остались юридическая проверка, подпись издателя и полная невизуальная доступность; заявлять полное соответствие WCAG/ASVS/SLSA по-прежнему нельзя.
