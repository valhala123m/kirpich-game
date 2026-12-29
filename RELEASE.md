# Выпуск релиза и цепочка поставок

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
| Source | локальный git, тег; GitHub-репозитория/защиты ветки/обязательного ревью пока нет | создать GitHub-репозиторий, защитить `main`, включить branch protection и review, ограничить права |
| Build | локальная сборка + неподписанный манифест; CI и release-workflow подготовлены, но не запускались в GitHub | запустить `ci.yml` на GitHub, затем `release.yml` по тегу; после этого появится проверяемый provenance от GitHub |
| Dependencies | версия WebView2 SDK закреплена, SHA-512 сверяется; SBOM создаётся | в CI дополнить SBOM подписью/аттестацией (attest-build-provenance уже включён); проверить зеркало NuGet |

### Статус первого реального запуска (29.12.2026)

- Репозиторий `valhala123m/kirpich-game` создан **приватным**; `main` запушен (итоговый commit `00c411f`, тег `v1.7.0`). CI run `52574825937` — **success**: все 12 наборов, сборка `.exe` с проверкой SHA-512 WebView2, упаковка и генерация манифестов прошли на `windows-latest`.
- Release run `52575873199` по тегу `v1.7.0`: шаги Tests / Build / Package — **success**, но шаг Attest build provenance остановился с сообщением GitHub: *«Feature not available for user-owned private repositories. To enable this feature, please make this repository public.»* Поэтому выгрузка артефактов и подписанная аттестация пока не созданы.
- Чтобы получить GitHub-подписанную SLSA-аттестацию, владельцу нужно разрешить сделать репозиторий публичным (после проверки: секретов и персональных скриншотов в истории нет) и перезапустить Release workflow. Без публичности остаётся локальный неподписанный `dist/provenance.json`.

## Ограничения

- GitHub Actions в этом рабочем каталоге не запускались: нет remote. YAML и PowerShell-скрипты проверены локально по содержанию/синтаксису, но первый реальный прогон — после push.
- `dist/` намеренно не коммитится: артефакты пересобираются из исходников; SHA-256 и SBOM лежат рядом в `dist/` и передаются пользователю вместе с релизом.
- Секреты (`ADMIN_KEY`, Telegram-токен, `INGEST_KEY`) в репозиторий не входят. `analytics-config.js` содержит только публичный ingest-ключ клиента — он по определению доступен игрокам и не даёт доступа к админке.
