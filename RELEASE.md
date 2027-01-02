# Выпуск релиза и цепочка поставок

**Итоговый статус аудита и остаточного риска:** [final-checklist-1.7.2.md](audit/kirpich/final-checklist-1.7.2.md).

## Что уже автоматизировано в репозитории

- `tools/run-tests.ps1` — синтаксис + 12 локальных E2E-наборов (без `site-live`, который проверяет уже задеплоенный сайт).
- `desktop/build.ps1` — сборка `.exe`; перед компиляцией проверяет SHA-512 `Microsoft.Web.WebView2.1.0.4402.50.nupkg` по значению из каталога NuGet. При несовпадении сборка останавливается.
- `tools/package-release.ps1` — собирает `dist/Кирпич-v<версия>.zip` из `.exe` и `release/guide.txt`, вызывает генератор манифестов.
- `tools/release-manifest.mjs` — создаёт `dist/SHA256SUMS.txt`, `dist/sbom.cdx.json` (CycloneDX 1.5) и **локальный неподписанный** `dist/provenance.json` (формат SLSA provenance, но не аттестация).
- `.github/workflows/ci.yml` — на push в `main` и pull request: синтаксис, тесты, сборка `.exe`, упаковка. Оба Actions закреплены на commit SHA.
- `.github/workflows/release.yml` — на тег `v*`: тесты, сборка, упаковка, затем `actions/attest-build-provenance` (SLSA-провенанс через OIDC/Sigstore) и выгрузка артефактов; Actions закреплены на commit SHA.
- `SECURITY.md` — политика раскрытия уязвимостей и контакт.
- `.gitignore` — исключает `*.env`, `deploy/server/kirpich.env`, `dist/`, `desktop/vendor/`, WebView2-пакеты, тестовые снимки/логи и пользовательские данные.

## Как выпустить следующий релиз

1. Поднять версию в `index.html` (строка версии и `?v=`), `desktop/src/Program.cs`, `analytics-config.js` и `release/guide.txt`; обновить README/audit-документы.
2. Убедиться, что `deploy/server/kirpich.env` и другие секреты не в индексе: `git status --short`, `git check-ignore -v deploy/server/kirpich.env`.
3. Локально: `powershell -NoProfile -ExecutionPolicy Bypass -File desktop/build.ps1`, затем `powershell -NoProfile -ExecutionPolicy Bypass -File tools/package-release.ps1`.
4. Закоммитить и поставить тег: `git add -A`, `git commit -m "Release x.y.z"`, `git tag vx.y.z`.
5. Отправить в GitHub: `git push -u origin main --follow-tags`. Release workflow соберёт артефакты в CI и создаст подписанную GitHub-аттестацию (при публичном репозитории её можно проверить командой `gh attestation verify <файл> --repo <owner>/<repo>`). Локальный `provenance.json` сам по себе **не является** SLSA-аттестацией.
6. Если нужна подпись Authenticode: получить сертификат у доверенного УЦ (OV/EV), добавить шаг подписи `signtool` с секретом сертификата **до** упаковки; сертификат и пароль в репозиторий не класть. На 29.12.2026 сертификата нет, `.exe` не подписан.
7. После тега — задеплоить `game/` на VPS по инструкции `deploy/server/README.md` и выполнить `node tests/site-live.mjs`.

## Статус по SLSA

| Трек | Сейчас | Что нужно до заявления уровня |
|---|---|---|
| Source | публичный GitHub-репозиторий, тег `v1.7.2`; `main` защищена: обязательный чек `quality` (strict), запрет force-push/удаления/нелинейной истории, `enforce_admins`, required conversation resolution; secret scanning и push protection включены. Required approving review отключён: единственный мейнтейнер | при появлении второго мейнтейнера включить независимое ревью; подписанные коммиты и полный SLSA Source |
| Build | CI run `52931645215` и Release run `52931670122` — success; GitHub OIDC/Sigstore-аттестация проверена `gh attestation verify` (exit 0) для exe/zip/SBOM/provenance; финальные артефакты 1.7.1 в `dist/` — CI-сборки | для более строгого уровня — изолированный builder и независимый контроль релизного процесса; локальный `provenance.json` остаётся неподписанным (`isAttested:false`) и сам по себе не является SLSA-аттестацией |
| Dependencies | версия WebView2 SDK закреплена, SHA-512 сверяется; CycloneDX 1.5 SBOM создаётся в CI и входит в аттестованные артефакты (подпись проверена) | проверить зеркало NuGet как источник зависимости и политику обновлений SDK |

### Итог первого реального выпуска (29.12.2026)

- Репозиторий **публичный**: https://github.com/valhala123m/kirpich-game . Итоговый коммит `7a2c492`, тег `v1.7.0` (тег переставлен на коммит с чистой историей тестовых скриншотов).
- **CI run `52580281114` — success** на `windows-latest`: 12 наборов, сборка `.exe` с проверкой SHA-512 WebView2, упаковка и манифесты.
- **Release run `52580285272` — success**: Tests, Build, Package, Attest build provenance (GitHub OIDC / Sigstore) и Upload artifact. Шаг аттестации подтверждён: `gh attestation verify` вернул exit 0 для `Кирпич.exe`, `Кирпич-v1.7.0.zip`, `sbom.cdx.json` и `provenance.json` (нужен доступный кэш: в этом окружении `XDG_CACHE_HOME` указывался на рабочую папку).
- CI-сборка проверена самопроверкой: `Кирпич.exe` (CI-артефакт) — `ok=true, collectionsOk=true, playingOk=true, overOk=true`.
- Финальные артефакты в `dist/` — это **скачанные из аттестованного Release run**: `Кирпич.exe` SHA-256 `d74a2038e77d20f9624265327cba2cbbc2e106e13bde846767893a1e86836745`, `Кирпич-v1.7.0.zip` SHA-256 `d4acb275abf48fa7363572f8055adee4c934f1797ba09965f401f3a9b9e62c81`. Локальный `provenance.json` указывает `gitCommit=7a2c492…`, `gitDirty=no`, `isAttested=false` (файл — метаданные; подписанная аттестация хранится в GitHub, а не внутри файла).
- Первый приватный запуск Release (`52575873199`, attempt 1) ожидаемо остановился на аттестации; после перевода репозитория в публичный и перезапуска шаг прошёл. CI первых попыток выявил и помог исправить две тестовые нестабильности (локаль `en-US`, скорость установки автоигрока после рестарта) и перезапись отслеживаемых скриншотов тестами.
- **Authenticode-подпись `.exe` по-прежнему отсутствует**: сертификат УЦ не выдавался. GitHub-аттестация подтверждает происхождение и целостность сборки, но не заменяет подпись издателя Windows.
- **Защита репозитория включена (29.12.2026):** branch protection для `main` — required status check `quality` (strict), `enforce_admins=true`, required linear history, запреты force-push и удаления, required conversation resolution; secret scanning и secret scanning push protection — `enabled`. Required approving review намеренно не включён: у репозитория один владелец-аккаунт, и он не смог бы мержить собственные изменения; для solo-репозитория это осознанное исключение.

### Выпуск 1.7.1 (31.12.2026)

- Тег `v1.7.1` указывает на `38d3d9c` (PR №3). CI run `52931645215` и Release run `52931670122` — success; шаг аттестации и выгрузка артефактов прошли.
- `gh attestation verify` — exit 0 для `Кирпич.exe`, `Кирпич-v1.7.1.zip`, `sbom.cdx.json`, `provenance.json`; провенанс: `gitCommit=38d3d9c…`, `gitDirty=no`. `.exe` SHA-256 `c0205faf84cd086e19dc723ffa1a99c32756a73947ecef71559e45b5b77deb2d`; zip — `f5e25d3c30b41158913a0310ddc4edcaec1fa3640167eb5d2136e252af54ab81`.
- CI-собранный `.exe` проверен самопроверкой: `ok=True, collectionsOk=True, playingOk=True, overOk=True, pause=true:playing`.
- Публикация на сайте: stamp `20261231-074332`; `/play/` версии 1.7.1, `/privacy/` и `/accessibility/` — 200; `site-live` — 15/15; сервис и таймер `kirpich-analytics-archive.timer` активны.
- Архив: 299 событий / 228 159 байт → 299 событий / 97 385 байт; 296 событий обезличено, удалено 294 top-level `net`; бэкап до очистки уничтожен, повторный dry-run — `eventsScrubbed: 0`.
- Остаются P1: внешняя юридическая проверка согласия, Authenticode-подпись `.exe`, полная невизуальная доступность. Полный реестр — [final-checklist-1.7.2.md](audit/kirpich/final-checklist-1.7.2.md).

### Выпуск 1.7.2 (02.01.2027)

- Тег `v1.7.2` указывает на `b4320b4` (PR №5). CI run `52931645215` и Release run `52931670122` — success; аттестация и выгрузка артефактов прошли.
- `gh attestation verify` — exit 0 для `Кирпич.exe`, `Кирпич-v1.7.2.zip`, `sbom.cdx.json`, `provenance.json`; провенанс: `gitCommit=b4320b4…`, `gitDirty=no`. `.exe` SHA-256 `26397d5f275540c6f20f8af491beb04d8eb49bcabc2ea531af5781d04f1d7ae4`; zip — `fb5710956c5116872064fc657e965f35021f0fda4b662e113ce52fab2ff3cc4c`.
- CI-собранный `.exe` проверен самопроверкой: `ok=True, collectionsOk=True, playingOk=True, overOk=True, pause=true:playing`.
- На сайте stamp `20270102-175322`: версия 1.7.2, `site-live` — 15/15, сервис и таймер архива активны. В production включена TOTP MFA: `/api/session` → `totpRequired:true`, вход с паролем+TOTP → 200, Bearer с `ADMIN_KEY` → 401.
- Секрет TOTP и файл подключения `deploy/server/kirpich-mfa-enroll.txt` не в git; для владельца — инструкция в [final-checklist-1.7.2.md](audit/kirpich/final-checklist-1.7.2.md).
- Локальные тесты — 15/15 (добавлен `tests/mfa.mjs`); модель угроз — [THREAT_MODEL.md](THREAT_MODEL.md), порядок инцидентов — [SECURITY.md](SECURITY.md).

## Ограничения

- GitHub Actions выполнены реально; в workflow остались только минорные предупреждения о Node 20 deprecation у закреплённых версий `actions/checkout@v4` и `actions/setup-node@v4`.
- `dist/` намеренно не коммитится: артефакты пересобираются из исходников; SHA-256 и SBOM лежат рядом в `dist/` и передаются пользователю вместе с релизом.
- Секреты (`ADMIN_KEY`, Telegram-токен, `INGEST_KEY`) в репозиторий не входят. `analytics-config.js` содержит только публичный ingest-ключ клиента — он по определению доступен игрокам и не даёт доступа к админке.
