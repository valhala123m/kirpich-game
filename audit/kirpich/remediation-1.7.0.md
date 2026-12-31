# «Кирпич» 1.7.0 — что исправлено по аудиту

**Дата релиза:** 29.12.2026  
**Версия:** 1.7.0 (exe 1.7.0.0; финальный SHA-256 CI-сборки `D74A2038E77D20F9624265327CBA2CBBC2E106E13BDE846767893A1E86836745`; см. §6)  
**Публикация:** stamp `20261229-163953`, `game.bak-20261229-163953`, `server.mjs.bak-20261229-163953`; сервис `kirpich-analytics` перезапущен, туннель остался активен.

Исходный аудит: [audit-report.md](audit-report.md) (состояние до 1.7.0). Здесь — статус каждой находки после исправлений, новые доказательства и незакрытые пункты.

**Финальный чек-лист и реестр остаточного риска:** [final-checklist-1.7.0.md](final-checklist-1.7.0.md).  
**Продолжение в 1.7.1:** [remediation-1.7.1.md](remediation-1.7.1.md), [final-checklist-1.7.1.md](final-checklist-1.7.1.md).

## 1. Итог

| Находка исходного аудита | Статус в 1.7.0 | Что сделано |
|---|---|---|
| **SEC-01 / приватность:** аналитика по умолчанию, IP, геолокация, fingerprint, «анонимная» подпись | ✅ **Исправлено** | Аналитика выключена по умолчанию; включается только кнопкой «включить»; DNT = отказ; старые очереди удаляются; cookies не пишутся без согласия; `ipwho.is`, IP, гео, GPU, WebGPU, Client Hints, батарея, экран, ОС-детали, ядра/память, UA, cookie-метаданные удалены из сбора; профиль минимизирован; сервер не сохраняет `net`/IP; UI/README переписаны; `gameVersion = 1.7.0` |
| **SEC-02:** нет CSP/HSTS/XFO/Permissions-Policy | ✅ **Исправлено** для `/play/`, CSS/JS, `/`, `/api/*` | CSP с nonce не нужен: статичные скрипты только `'self'`; добавлены CSP + meta CSP (для WebView2), HSTS с `includeSubDomains`, XFO DENY/`frame-ancestors 'none'`, Permissions-Policy, COOP/CORP; ответы `/api` — `default-src 'none'`; проверено на живом сайте |
| **SEC-03:** `/collect` без rate limit, CORS `*`, PNA, неограниченный рост | 🟡 **В основном исправлено** | Лимит 120 POST/мин и 600 событий/мин на IP; CORS только для своих origin (сайт, WebView2, loopback для тестов); PNA удалён; лимиты тела/пачки сохранены; `net`/IP больше не пишется. Остаётся: лимиты in-memory и per-process, нет ротации/архивации JSONL и WAF-правил на Cloudflare; для роста трафика — следующий шаг |
| **SEC-04:** сессии админа (детерминированный токен, отзыв в памяти, 30 дней, без MFA) | 🟡 **Частично** | Случайный `sid` 128 бит, HMAC v2, формат `exp.sid.sig`; отозванные токены сохраняются в `revoked-sessions.json` и переживают рестарт; cookie `HttpOnly/Secure/SameSite=Lax`; старые сессии требуют повторного входа. MFA, снижение TTL по умолчанию и защита от распределённого перебора — остаются |
| **WCAG: запрет масштабирования** | ✅ **Исправлено** | Вместо `maximum-scale=1, user-scalable=no` — `width=device-width, initial-scale=1, viewport-fit=cover`; мобильный layout после этого починен через `visualViewport` в `fit()` — снова ровно 390×844, без горизонтального скролла |
| **WCAG: контраст** | ✅ **Исправлено** | Токены затемнены: статусы мастерской 7,16:1, счётчики вкладок 6,40:1, награда 6,06:1, статы/достижения 6,06–6,14:1, подсказка паузы 6,44:1. axe-core больше не фиксирует нарушений контраста; часть узлов остаётся в `incomplete` из-за градиентов/псевдоэлементов — это ручная проверка, не violation |
| **WCAG: Label in Name** | ✅ **Исправлено** | `aria-label` кнопок меню теперь включает видимый текст и число; у карточек мастерской `aria-label` убран — имя строится из видимых названия, статуса и цены; крестики закрытия обёрнуты в `aria-hidden`; `.keys` получил `role="group"`; h1 добавлены на все экраны-диалоги |
| **WCAG: диалоги и фокус** | ✅ **Исправлено** | Мастерская и достижения — `role="dialog" aria-modal="true" aria-labelledby`; при открытии фокус переходит на крестик, Tab удерживается внутри, `btnMute` становится `inert`, при закрытии фокус возвращается на открывшую кнопку; пауза/поражение тоже диалоги, фокус — на «Продолжить»/«Ещё раз»; при возобновлении фокус снимается со скрытой кнопки (Space снова = взмах) |
| **WCAG: canvas и live-регионы** | 🟡 **Существенно улучшено** | Добавлены `#gameAnnounce` (`role=status`, polite) и `#gameAlert` (`role=alert`): старт, каждое очко, пауза, продолжение, итог с рекордом/причиной/кирпичиками; `wardrobeHint` — `aria-live=polite`. Скринридер теперь получает состояние игры. Полная невизуальная игра в аркаду по-прежнему ограничена: препятствия и их положение не передаются и не озвучиваются; это остаётся в дорожной карте |
| **WCAG: мелкий текст и цели касания** | 🟡 **Улучшено, не идеально** | На мобильном минимальный текст поднят с 7,5 до 10,5–13 px (служебные подписи 11 px, названия карточек 13 px); зоны нажатия `.chip-btn`, `.shop-tab`, `.link-btn`, `.collection-close`, `.round-btn` расширены псевдоэлементом `::after` (визуальный размер не меняется). Визуальная кнопка закрытия остаётся 25×25 px (кликабельная область ~43×43); часть подписей всё ещё 10–11 px — можно поднять до 12 px в следующем проходе |
| **`fit()` / мобильная вёрстка после снятия запрета зума** | ✅ **Исправлено** | `viewportSize()` берёт минимум из `innerWidth/innerHeight` и `visualViewport`; `fit()` и расчёт высокой сцены используют его. Чистый запуск 390×844@2x: `innerWidth=390`, stage 390×844, `worldH=1039`, scrollW=390; `tests/mobile.mjs` и `tests/mobile-audio.mjs` — PASS |
| **SSDF / SLSA:** git/CI/подпись/SBOM/provenance | 🟡 **Добавлено после релиза; Authenticode остаётся открытым** | В код-релиз 1.7.0 не входило; после релиза добавлены git, CI/Release, GitHub-аттестация, SBOM, защита ветки и secret scanning (см. §6). Не закрыты Authenticode, независимое ревью, подписанные коммиты и строгий SLSA Build L2/L3 |
| **ASVS:** атомарные пункты вне кода выше | 🟡 | После 1.7.0 закрыты V3/V12/V14-блокеры и часть V4/V7. Остаются MFA/политика паролей, WAF/распределённые лимиты, формальный threat model и SAST; CI уже есть, ASVS-сертификация не заявляется |

## 2. Доказательства после исправлений

### Доступность

- **axe-core 4.14.1**, runOnly WCAG 2.0/2.1/2.2 A/AA + best-practice, 13 состояний desktop/mobile:
  - было (до 1.7.0): 1–4 нарушения на экран (контраст до 15+ узлов, Label in Name, meta-viewport, page-has-heading-one);
  - стало: **0 violations во всех 13 состояниях** (`axe-all.json`; `a11y-run-after.log` — 0 violations на 13 состояниях, 32–35 passes). Комбинированный скрипт переключает уже открытую desktop-сессию в mobile-эмуляцию и в конце падает на скриншоте из-за промежуточного 413-px layout viewport, поэтому чистый мобильный результат подтверждён отдельным запуском `a11y-mobile-final.mjs` / `a11y-mobile-final.log` / `axe-mobile-final.json`: **390×844, stage 390×844, 0 violations** в menu / workshop-skins / pause / gameover.
  - Чистый мобильный запуск 390×844@2x: `iw=390, ih=844, stage=[390,844]`, axe `menu=0/32, workshop-skins=0/34, pause=0/32, gameover=0/32`; `INCOMPLETE` только `color-contrast` (фон из градиента/псевдоэлемента) и `label-content-name-mismatch` на крестике закрытия (декоративный × скрыт от скринридера); `evidence/a11y-mobile-final.log`, `axe-mobile-final.json`.
  - В `incomplete` остались contrast-узлы, которые axe не может посчитать из-за градиентов; все подтверждённые им ранее проблемные токены теперь имеют запас ≥ 4,5:1; финальная ручная проверка градиентов — за дизайнером.
- **Что ещё измерено:** минимальный текст на мобильном в мастерской — 11 px (было 7,5), самое мелкое — 10,1 px («кирпичиков» в кошельке); `fit()` восстановил исходное соотношение; клавиатурный фокус и порядок проверены тестами `interactions`, `menu-return`.

### Приватность

Живой сайт `https://kirpich.zakenl2valakas.xyz/play/?v=1.7.0&audit=privacy` в чистом профиле Chrome (`evidence/privacy-live-check.json`):

- `pref:false`, `enabled:false`, `queue:0`, подпись — «Статистика выключена — данные не отправляются», кнопка — «включить»;
- `document.cookie` пуст, среди запросов **нет `/collect` и `ipwho.is`**; запросы только к пяти файлам игры на своём origin (+ Cloudflare Insights beacon, не управляемый игрой — это отдельно отмечено в отчёте);
- тест `tests/analytics.mjs`: opt-in работает, выключение очищает очередь, флаги `on/off` сохраняются; в `app_open` нет `net`, IP, гео, экрана, GPU, cookie, UA; сервер не прикладывает `net`; Telegram-сообщение запуска больше не содержит IP/геокод/провайдера/экран; рендер дашборда не показывает сеть/IP; старые колонки CSV сохранены для совместимости архива, новые поля пустые. **ALL ANALYTICS CHECKS PASSED**.

### Заголовки и безопасность (живой ответ, `curl`/Node fetch)

`/play/?v=1.7.0`: `content-security-policy` (default-src 'self', strict script/style, frame-ancestors 'none', object-src 'none', base-uri 'none', form-action 'self'), `strict-transport-security: max-age=31536000; includeSubDomains`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, `permissions-policy` ограничивает camera/mic/geo/payment/usb, `cross-origin-opener-policy: same-origin`, `cross-origin-resource-policy: same-origin`.
`/`: CSP с `frame-ancestors 'none'`, те же HSTS/XFO/COOP/CORP; дашборд успешно открывается под этой CSP (проверено `tests/analytics.mjs`, `site-auth.mjs`); `/api/health` отдаёт `default-src 'none'` CSP. `GET /play` по-прежнему `301 → /play/`, обходы whitelist — `404`.

Сырые живые ответы сохранены в `evidence/live-headers-1.7.0.json` (`/play/?v=1.7.0` 200, `/` 200, `/api/health` 200, `/api/stats` без входа 401).

Приватность/безопасность в коде:

- `analytics.js` не содержит `ipwho`, WebGL/WebGPU/Client Hints/батареи/сбора cookie; `collectProfile()` возвращает только `newInstall, installSource, firstSeenAt, os, browser, shell, language, locale, reducedMotion, mobile, deviceKind`;
- удалены `lookupNetInfo`, `lookupClientHints`, `lookupBattery`, `lookupWebGpu`, `collectGpuInfo`, `collectCookieInfo`;
- `analytics-config.js`: `gameVersion: "1.7.0"`;
- `server.mjs`: `revokedSessionsFile = dataDir/revoked-sessions.json`; лимиты `/collect`; CORS `https://kirpich.zakenl2valakas.xyz`, `https://kirpich.local`, loopback для тестов; `Access-Control-Allow-Origin` не `*`; PNA отсутствует.

### Тесты и сборка

**Финальный полный прогон 13 наборов — 13/13 PASS** (`evidence/final-test-summary.json`, логи `final-test-*.log`): interactions, music, mobile-audio, mobile, progress, shop, menu-return, web-game, playthrough, analytics, site-auth, site-live, visual. В процессе отладки `mobile-audio` один раз дал тайминговый сбой первого touch-аудио (`context:suspended` при одном и том же коде), повторный запуск и финальный прогон — PASS; причина не в продуктовом регрессе, но стоит следить за стабильностью строгого autoplay-теста. Ранее в аудите два теста (`interactions`, `mobile`) падали на таймингах — также прошли после повторов и в финальном прогоне; их стоит укрепить (не входило в 1.7.0).

- `tests/analytics.mjs`: новые проверки opt-in, минимизации, CORS, отсутствия `net`, сохранения отзыва сессий; **PASS**;
- `tests/site-auth.mjs`: HMAC-сессия v2, вход/выход, HttpOnly/Secure/SameSite; **PASS**;
- `tests/site-live.mjs`: SHA-256 файлов 1.7.0, новые security-заголовки, музыка, 2 очка, 0 ошибок JS; **PASS**;
- `tests/web-game.mjs`: локальный сервер, CSP/HSTS/XFO/PP/COOP/CORP, whitelist, гардероб; **PASS**;
- `tests/mobile.mjs` + `mobile-audio.mjs`: 390×844@2x, 16 кирпичиков, кнопка «В меню», мастерская, тапы; **PASS**;
- `tests/shop.mjs` (28 проверок), `progress.mjs`, `menu-return.mjs`, `interactions.mjs`, `music.mjs`, `playthrough.mjs` (45 очков), `visual.mjs`; **PASS**;
- `Кирпич.exe 1.7.0 --self-test`: `ok=true, collectionsOk=true, playingOk=true, overOk=true, pauseCheck="true:playing", score=6`; exe 1 240 576 байт; zip `Кирпич-v1.7.0.zip` 392 328 байт (exe + инструкция). Authenticode по-прежнему **NotSigned**.

## 3. Изменённые файлы 1.7.0

`index.html` (meta viewport, CSP-meta, диалоги/ARIA, live-регионы, тексты статистики, версия/ассеты), `style.css` (контрастные токены, sr-only, мобильные шрифты и hit-area, `.over-actions`), `game.js` (viewportSize/fit, приватность UI, фокус/диалоги/trap, live-анонсы, aria-label, версия), `analytics.js` (opt-in, удаление fingerprint/IP, минимизированный профиль, Telegram-текст), `analytics-config.js` (gameVersion), `analytics/server.mjs` (CSP/security headers, rate limit, CORS/PNA, без `net`, сессии с sid + persistent revocation), `tests/analytics.mjs`, `tests/site-auth.mjs`, `tests/web-game.mjs`, `tests/site-live.mjs`, `tests/menu-return.mjs`, `README.md`, `deploy/server/README.md`, `dist/Кирпич.exe`, `dist/Кирпич-v1.7.0.zip`. Плюс новые доказательства в `audit/kirpich/evidence/`.

## 4. Что осталось (честно)

1. **NIST SSDF / SLSA:** после релиза 1.7.0 добавлена база (см. §6) и выпущен публичный релиз: CI/Release на GitHub успешны, GitHub-подписанная аттестация проверена, `main` защищена, secret scanning и push protection включены. Формально ещё не закрыты: независимое обязательное ревью (осознанно отключено для единственного мейнтейнера), подписанные коммиты, подпись `.exe` сертификатом УЦ и более строгий уровень SLSA Build (изолированный builder/независимый контроль релиза).
2. **Юридический аудит согласия:** реализован opt-in и минимизация; текст политики/юрисдикцию (Украина/ЕС) должен проверить юрист. Старый архив событий содержит IP/гео — нужно решение владельца об удалении/обезличивании и сроке хранения. Cloudflare Insights beacon не управляется игрой; описать/отключить на уровне Cloudflare.
3. **MFA** для админки, распределённый rate limit/WAF, ротация/архивация JSONL и мониторинг аномалий `/collect`.
4. **Полная невизуальная доступность:** live-регионы добавлены, но canvas-препятствия не описываются для скринридера; это ограничение аркады, а не закрытый пункт. Также остались: ограничение landscape на смартфонах (`.rotate-hint`), мелкие 10–11 px подписи на мобильном, `incomplete` axe для градиентного контраста и крестика закрытия.
5. **Стабильность E2E:** тайминговые проверки `interactions`, `mobile`, `mobile-audio` иногда дают ложные сбои; нужен CI-прогон и укрепление ожиданий (ждать состояние, а не абсолютный `vy`). В финальном прогоне все 13 PASS.
6. **Проверка на реальных устройствах:** iPhone/Safari, Android Chrome, Firefox — по-прежнему только эмуляция/Windows Chrome/WebView2.

## 5. Как перепроверить

```powershell
node tests\analytics.mjs        # opt-in, нет IP/гео, CORS, сессии
node tests\site-auth.mjs        # вход/выход, cookie
node tests\site-live.mjs        # боевой сайт: SHA-256, заголовки, музыка, полёт
node audit\kirpich\evidence\a11y-mobile-final.mjs   # мобильный axe-core 390×844
node audit\kirpich\evidence\privacy-live-check.mjs # боевой профиль: статистика выключена, нет collect/ipwho
```

Для проверки заголовков вручную: `curl -sSI https://kirpich.zakenl2valakas.xyz/play/ | findstr /I "content-security strict-transport x-frame permissions cross-origin"` (в PowerShell — `curl.exe -sSI ...`).

## 6. SSDF/SLSA-база, добавленная после релиза 1.7.0

Это уже не только рекомендации — в проекте появились:

- **локальный git-репозиторий** с веткой `main`, коммитом релиза и аннотированным тегом `v1.7.0`; `.gitignore` исключает `*.env`, `deploy/server/kirpich.env`, `dist/`, `desktop/vendor/`, `.nupkg`, тестовые логи/снимки и пользовательские данные — секреты в индекс не попали;
- **`SECURITY.md`** — контакт для раскрытия уязвимостей, сроки ответа, правила добросовестного исследования;
- **`RELEASE.md`** — пошаговый процесс выпуска, честный статус SLSA Source/Build и что ещё нужно для подписи;
- **`tools/run-tests.ps1`** — единый локальный прогон 12 E2E-наборов (без боевого `site-live`) и синтаксических проверок;
- **`.github/workflows/ci.yml`** — на `push`/pull request: тесты → сборка exe → упаковка/манифест; `actions/checkout`, `actions/setup-node` закреплены на полных commit SHA;
- **`.github/workflows/release.yml`** — на тег `v*`: тесты → сборка → упаковка → `actions/attest-build-provenance@v3` (OIDC/Sigstore, подписанная SLSA-аттестация) → `actions/upload-artifact`; оба дополнительных Action также закреплены на commit SHA;
- **`desktop/build.ps1`** перед компиляцией проверяет SHA-512 скачанного `Microsoft.Web.WebView2.1.0.4402.50.nupkg` по значению из каталога NuGet (`424rmGU0…dDR0Q==`); при несовпадении сборка останавливается;
- **`tools/package-release.ps1` + `tools/release-manifest.mjs`** — собирают zip из `release/guide.txt`, генерируют `dist/SHA256SUMS.txt`, `dist/sbom.cdx.json` (CycloneDX 1.5: приложение, WebView2 SDK с SHA-512/256, WebView2 Runtime, .NET Framework 4.x) и `dist/provenance.json` в формате SLSA provenance. **`provenance.json` — локальный неподписанный (`isAttested:false`)**, он не заменяет аттестацию GitHub; он ссылается на commit тега `v1.7.0` (актуальный хеш — в самом `dist/provenance.json`) и чистый статус дерева;
- **финальные файлы релиза 1.7.0** — это аттестованные CI-артефакты из GitHub Release run `52580285272`: `dist/Кирпич.exe` SHA-256 `d74a2038…6745`, `dist/Кирпич-v1.7.0.zip` SHA-256 `d4acb275…2c81`; `dist/SHA256SUMS.txt` содержит контрольные суммы exe, zip, SBOM и provenance. CI-собранный `.exe` дополнительно прошёл локальную самопроверку (`ok=true`).

**Что это меняет в оценке:** есть версионирование, публичный GitHub-репозиторий и тег, защита ветки `main` и подписанная GitHub-аттестация сборки. Однако обязательное независимое ревью не включено (единственный мейнтейнер), коммиты не подписаны, а строгий SLSA Build требует большего, чем GitHub OIDC-аттестация. Подпись Authenticode и MFA остаются невыполненными.

**Обновление, 29.12.2026 (первый реальный прогон — успех):** репозиторий https://github.com/valhala123m/kirpich-game переведён в **публичный**; перед push из индекса/истории удалены скриншоты админ-панели с реальными IP/геолокацией, история пересобрана с нуля. Итоговый коммит `7a2c492`, тег `v1.7.0`. **CI run `52580281114` — success**, **Release run `52580285272` — success**: Tests, Build (с проверкой SHA-512 WebView2), Package, Attest build provenance (GitHub OIDC/Sigstore) и Upload artifact. `gh attestation verify` — **exit 0** для всех четырёх артефактов. В ходе первых попыток CI были исправлены только тестовые нестабильности (`ru-RU`→локаль runner, тайминг автоигрока после рестарта, перезапись отслеживаемых скриншотов). Local `provenance.json` CI-артефакта: `gitCommit=7a2c492…`, `gitDirty=no`, `isAttested=false` (подписанная аттестация живёт в GitHub, а не внутри файла). **Authenticode-сертификата/подписи издателя по-прежнему нет**.

**Защита репозитория (29.12.2026):** включены branch protection для `main` — required status check `quality` (strict), `enforce_admins=true`, required linear history, запреты force-push и удаления, required conversation resolution; secret scanning и secret scanning push protection — `enabled` (проверено API). Required approving review намеренно не включён: единственный владелец-аккаунт не смог бы мержить собственные изменения — осознанное исключение для solo-репозитория. MFA админки, WAF и остальные пункты §4 остаются.
