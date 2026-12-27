# Epos-RE

Быстрый альтернативный Android-клиент для **ЭПОС (Электронная Пермская Образовательная Система)** с нативным Rust-ядром, двумя темами оформления (**Google Pixel** и **Небесный Восток**), навигацией Liquid Glass и раздельными OTA-обновлениями APK и интерфейса (Hot-UI).

## Скачать

**[Скачать APK последней версии](https://github.com/1roman7/Epos-RE/releases/latest/download/Epos-RE.apk)**

- Постоянная ссылка всегда указывает на актуальный подписанный **универсальный `Epos-RE.apk`** (`io.github.eposre.app`, `arm64-v8a` + `armeabi-v7a`, Android 8.0+, ~5 МБ) — одна сборка подходит для всех современных и более старых Android-смартфонов.
- Тестовые сборки из ветки `beta` публикуются как GitHub Actions Artifacts (или по ручному запуску в отдельный prerelease `beta`) и не затрагивают стабильный релиз `latest`.

> **Примечание о предупреждениях безопасности Android / Play Protect.** При установке APK вне Google Play и RuStore система может показать стандартное предупреждение о неизвестном разработчике или неподтверждённом приложении. Сборка выполняется открыто в GitHub Actions: вы можете сверить контрольную сумму **SHA-256** файла `Epos-RE.apk` из `manifest.json` / лога сборки и изучить исходный код репозитория.

## Особенности

- **Два стиля оформления:** **Google Pixel** (по умолчанию, светлая и тёмная темы) и **Небесный Восток** (`guofeng`) с переключением в настройках профиля.
- **Плавный интерфейс и сезонные сцены:** нижняя панель **Liquid Glass**, анимированный зимний медведь в стиле Google Pixel и заснеженная пагода в стиле «Небесный Восток».
- **Быстрое нативное Rust-ядро:** универсальный APK (`io.github.eposre.app`) включает `libepos_core.so` для обеих архитектур (`arm64-v8a` и `armeabi-v7a`, Android 8.0+, ~5 МБ).
- **Раздельные OTA-обновления:** APK и веб-интерфейс (Hot-UI) обновляются независимо через GitHub Releases с проверкой SHA-256 и автоматическим откатом.

## Скриншоты

### Оформление и основные экраны

| Google Pixel · Тёмная | Google Pixel · Светлая | Небесный Восток | Оценки и аналитика |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/pixel_diary_dark.png" alt="Google Pixel — тёмная тема" width="210" /> | <img src="docs/screenshots/pixel_diary_light.png" alt="Google Pixel — светлая тема" width="210" /> | <img src="docs/screenshots/guofeng_diary.png" alt="Небесный Восток — дневник" width="210" /> | <img src="docs/screenshots/pixel_marks_dark.png" alt="Оценки и аналитика" width="210" /> |

### Настройки, блок «О приложении» и OTA-обновления

| Профиль · Свёрнуто | Google Pixel · Раскрыто | Небесный Восток · Раскрыто | Обновление APK |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/pixel_profile_about_collapsed.png" alt="Профиль и свёрнутый блок О приложении" width="210" /> | <img src="docs/screenshots/pixel_profile_about_expanded.png" alt="Раскрытый блок О приложении в Google Pixel" width="210" /> | <img src="docs/screenshots/guofeng_profile_about_expanded.png" alt="Раскрытый блок О приложении в Небесном Востоке" width="210" /> | <img src="docs/screenshots/update_modal_pixel_dark.png" alt="Окно загрузки обновления APK" width="210" /> |

## Отказ от ответственности и контакты

- **Независимый неофициальный форк.** Проект не связан с официальным приложением ЭПОС и не является его продуктом.
- **Оригинальный ЭПОС** (Электронная Пермская Образовательная Система, пакет `ru.permkrai.school`):
  - Оператор: **Министерство информационного развития и связи Пермского края** (совместно с Министерством образования и науки Пермского края; Постановление Правительства Пермского края от 30.09.2020 № 730-п).
  - Официальные ресурсы: [edu-epos.permkrai.ru](https://edu-epos.permkrai.ru) · [uchebnik.permkrai.ru](https://uchebnik.permkrai.ru) · `uchebnik@permkrai.ru` · `8-800-505-89-66`.
- **Обратная связь и исходный код:**
  - Telegram: **[@lx_lox3](https://t.me/lx_lox3)**
  - GitHub: **[github.com/1roman7/Epos-RE](https://github.com/1roman7/Epos-RE)**

## Структура проекта

```text
.
├── .github/workflows/          # CI/CD: beta-сборка, релиз APK, отдельный Hot-UI OTA
├── docs/screenshots/           # Скриншоты интерфейса для README
├── web-prototype/              # Веб-интерфейс (React 18 + Vite): Google Pixel и Небесный Восток
└── android-app/                # Android-оболочка (Kotlin, AGP 8.7.2, minSdk 26, targetSdk 35)
    ├── app/src/main/jniLibs/   # Нативные библиотеки libepos_core.so (arm64-v8a, armeabi-v7a)
    └── rust-core/              # Исходники нативного Rust-ядра и скрипт сборки build_android.py
```

## Архитектура OTA-обновлений

Обновления доставляются напрямую через **GitHub Releases** без промежуточного сервера и без встроенных токенов:

- **Стабильный канал (`release`):** `https://github.com/1roman7/Epos-RE/releases/latest/download/manifest.json`
- **Тестовый канал (`beta`):** `https://github.com/1roman7/Epos-RE/releases/download/beta/manifest.json`

Манифест `manifest.json` (`schema: 1`) разделяет два независимых контура:

1. **`apk`** (`versionCode`, `versionName`, `url`, `sha256`, `sizeBytes`, `changelog`) — полное обновление `Epos-RE.apk` с проверкой SHA-256 и установкой через `FileProvider`.
2. **`hotUi`** (`bundleVersion`, `minAppCode`, `maxAppCode`, `url`, `sha256`, `sizeBytes`, `description`) — архив `ui-v<N>.zip` с веб-интерфейсом. Приложение проверяет SHA-256, распаковывает бандл во внутреннюю директорию (с защитой от zip-slip и атомарным переключением) и откатывается к встроенному UI при сбое запуска.

Благодаря этому правки интерфейса выпускаются через `hot-ui.yml`, не пересобирая и не перезаписывая `Epos-RE.apk`.

## Локальная сборка

Требования: Node.js 20+, JDK 17, Android SDK (API 35), при пересборке `rust-core` — Rust (`aarch64-linux-android`, `armv7-linux-androideabi`, компонент `llvm-tools`; либо Android NDK для `--mode ndk`).

```bash
# 1. Сборка веб-интерфейса
cd web-prototype
npm ci
npm run build

# 2. Копирование бандла в Android assets (пример для bash)
rm -rf ../android-app/app/src/main/assets/www
mkdir -p ../android-app/app/src/main/assets/www
cp -r dist/* ../android-app/app/src/main/assets/www/

# 3. (Опционально) Пересборка нативного Rust-ядра libepos_core.so (--mode auto|stubs|ndk)
cd ../android-app/rust-core
python3 build_android.py --mode stubs

# 4. Сборка APK (без signing-переменных соберётся неподписанный release APK)
cd ..
./gradlew :app:assembleRelease -PotaChannel=release -PgithubReleasesRepo=1roman7/Epos-RE
```

Для подписанной локальной сборки задайте переменные окружения `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` и `ANDROID_KEY_PASSWORD` — в репозитории ключи и пароли не хранятся.

## GitHub Actions и Secrets

| Workflow | Триггер | Назначение |
| --- | --- | --- |
| [`build-beta.yml`](.github/workflows/build-beta.yml) | `push` в `beta`, `workflow_dispatch` | Собирает `Epos-RE.apk`, `ui-v<N>.zip`, `manifest.json` и выгружает в Artifacts; опционально (`publish_beta_prerelease=true`) обновляет prerelease `beta`, не трогая `latest`. |
| [`release.yml`](.github/workflows/release.yml) | `workflow_dispatch`, push тега `v*` (с ветки `main`) | Проверяет наличие секретов подписи, собирает подписанный `Epos-RE.apk`, `ui-v<N>.zip` и `manifest.json`, проверяет подпись через `apksigner` и публикует релиз `v<versionName>` с флагом `latest`. |
| [`hot-ui.yml`](.github/workflows/hot-ui.yml) | `workflow_dispatch` | Собирает только `web-prototype` → `ui-v<bundle_version>.zip`, скачивает текущий `manifest.json` выбранного канала (`release` или `beta`), сохраняет блок `apk` без изменений и обновляет `hotUi` + архив в том же релизе. |

### Секреты репозитория (Settings → Secrets and variables → Actions)

Необходимы для `release.yml` (и опционально используются в `build-beta.yml`, если настроены):

- `ANDROID_KEYSTORE_BASE64` — base64-содержимое release keystore (`.jks`)
- `ANDROID_KEYSTORE_PASSWORD` — пароль keystore
- `ANDROID_KEY_ALIAS` — alias ключа подписи
- `ANDROID_KEY_PASSWORD` — пароль ключа подписи
