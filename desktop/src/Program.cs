// «Кирпич, который научился летать» — настольная оболочка для Windows.
// Один исполняемый файл: внутри игра (HTML/CSS/JS), иконка и сборки WebView2.
// Требуется только установленный в системе Microsoft Edge WebView2 Runtime
// (входит в состав Windows 10/11).

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Кирпич, который научился летать")]
[assembly: AssemblyDescription("Аркада про кирпич, который отрастил верёвочки вместо крыльев")]
[assembly: AssemblyProduct("Кирпич, который научился летать")]
[assembly: AssemblyCompany("")]
[assembly: AssemblyCopyright("")]
[assembly: AssemblyVersion("1.7.2.0")]
[assembly: AssemblyFileVersion("1.7.2.0")]
[assembly: AssemblyInformationalVersion("1.7.2")]

namespace KirpichGame
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                Boot.Init(args);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Не удалось подготовить файлы игры:\n\n" + ex.Message,
                    "Кирпич, который научился летать",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return 1;
            }
            return Launcher.Run(args);
        }
    }

    /// <summary>Распаковка встроенных ресурсов и подключение сборок WebView2.</summary>
    internal static class Boot
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string lpPathName);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr LoadLibrary(string lpFileName);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        internal const string HostName = "kirpich.local";
        internal const string AppTitle = "Кирпич, который научился летать";

        internal static string RootDir;
        internal static string WebDir;
        internal static string BinDir;
        internal static string SelfTestPath;
        internal static string DataDirOverride;
        internal static bool SelfTest { get { return SelfTestPath != null; } }

        internal static void Init(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--self-test" && i + 1 < args.Length)
                    SelfTestPath = Path.GetFullPath(args[i + 1]);
                else if (args[i] == "--data-dir" && i + 1 < args.Length)
                    DataDirOverride = Path.GetFullPath(args[i + 1]);
            }

            // Основное место — %LOCALAPPDATA%\KirpichLetayushchiy.
            // Если папка профиля недоступна для записи (гостевой режим, песочница),
            // пробуем временную папку, затем папку рядом с exe.
            string[] candidates;
            if (DataDirOverride != null)
            {
                candidates = new string[] { DataDirOverride };
            }
            else
            {
                candidates = new string[]
                {
                    Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "KirpichLetayushchiy"),
                    Path.Combine(Path.GetTempPath(), "KirpichLetayushchiy"),
                    Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "KirpichData")
                };
            }
            Exception lastError = null;
            foreach (string candidate in candidates)
            {
                try
                {
                    string web = Path.Combine(candidate, "web");
                    string bin = Path.Combine(candidate, "bin");
                    Directory.CreateDirectory(web);
                    Directory.CreateDirectory(bin);
                    RootDir = candidate;
                    WebDir = web;
                    BinDir = bin;
                    lastError = null;
                    break;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                }
            }
            if (RootDir == null)
                throw new IOException("Нет доступной папки для данных игры.", lastError);

            // Игровые файлы и нативная библиотека WebView2 распаковываются из ресурсов exe.
            Extract("index.html", Path.Combine(WebDir, "index.html"));
            Extract("style.css", Path.Combine(WebDir, "style.css"));
            Extract("game.js", Path.Combine(WebDir, "game.js"));
            Extract("analytics-config.js", Path.Combine(WebDir, "analytics-config.js"));
            Extract("analytics.js", Path.Combine(WebDir, "analytics.js"));
            string loader = Path.Combine(BinDir, "WebView2Loader.dll");
            Extract("WebView2Loader.dll", loader);

            SetDllDirectory(BinDir);
            LoadLibrary(loader);
            AppDomain.CurrentDomain.AssemblyResolve += OnAssemblyResolve;

            try { SetProcessDPIAware(); } catch { /* не критично */ }
        }

        private static Assembly OnAssemblyResolve(object sender, ResolveEventArgs args)
        {
            string simple;
            try { simple = new AssemblyName(args.Name).Name; }
            catch { return null; }
            if (simple == "Microsoft.Web.WebView2.Core") return LoadManaged("WebView2.Core.dll");
            if (simple == "Microsoft.Web.WebView2.WinForms") return LoadManaged("WebView2.WinForms.dll");
            return null;
        }

        // Сборки WebView2 загружаются в память прямо из ресурсов exe:
        // так они не зависят от политики загрузки файлов .NET Framework.
        private static Assembly LoadManaged(string resourceName)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
            {
                if (stream == null) return null;
                using (MemoryStream ms = new MemoryStream())
                {
                    stream.CopyTo(ms);
                    return Assembly.Load(ms.ToArray());
                }
            }
        }

        /// <summary>Извлекает ресурс во временную папку приложения, если содержимое отличается.</summary>
        private static void Extract(string resourceName, string destination)
        {
            byte[] data;
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
            {
                if (stream == null) throw new InvalidOperationException("В сборке отсутствует ресурс " + resourceName);
                using (MemoryStream ms = new MemoryStream())
                {
                    stream.CopyTo(ms);
                    data = ms.ToArray();
                }
            }

            try
            {
                if (File.Exists(destination))
                {
                    byte[] old = File.ReadAllBytes(destination);
                    if (old.Length == data.Length)
                    {
                        bool same = true;
                        for (int i = 0; i < old.Length; i++)
                        {
                            if (old[i] != data[i]) { same = false; break; }
                        }
                        if (same) return;
                    }
                }
            }
            catch { /* пробуем перезаписать */ }

            string temp = destination + ".new";
            File.WriteAllBytes(temp, data);
            try
            {
                if (File.Exists(destination)) File.Delete(destination);
                File.Move(temp, destination);
            }
            catch
            {
                try { if (File.Exists(temp)) File.Delete(temp); } catch { }
                if (!File.Exists(destination)) throw;
            }
        }
    }

    internal static class Launcher
    {
        [STAThread]
        internal static int Run(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object s, System.Threading.ThreadExceptionEventArgs e)
            {
                ReportUnexpected(e.Exception);
            };
            try
            {
                using (GameForm form = new GameForm())
                {
                    Application.Run(form);
                }
                return 0;
            }
            catch (Exception ex)
            {
                ReportUnexpected(ex);
                return 1;
            }
        }

        private static void ReportUnexpected(Exception ex)
        {
            if (Boot.SelfTest)
            {
                try { File.WriteAllText(Boot.SelfTestPath, "{\"ok\":false,\"stage\":\"crash\",\"error\":" + GameForm.JsonEscape(ex.ToString()) + "}", new UTF8Encoding(false)); } catch { }
                return;
            }
            try
            {
                MessageBox.Show(
                    "Непредвиденная ошибка:\n\n" + ex.Message,
                    Boot.AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch { }
        }
    }

    public sealed class GameForm : Form
    {
        private readonly WebView2 view;
        private readonly bool selfTest;
        private readonly string baseDir;
        private Timer watchdog;
        private bool selfTestBusy;
        private bool selfTestFinished;

        public GameForm()
        {
            selfTest = Boot.SelfTest;
            baseDir = selfTest ? Path.GetDirectoryName(Boot.SelfTestPath) : null;

            Text = Boot.AppTitle;
            BackColor = Color.FromArgb(25, 21, 51);
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = true;
            ShowIcon = true;
            StartPosition = FormStartPosition.CenterScreen;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            // Размер окна: пропорция 2:3 под игровое поле, с учётом DPI и рабочего стола.
            float dpi = 1f;
            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) dpi = g.DpiX / 96f;
            }
            catch { }
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int desiredH = (int)Math.Round(960.0 * Math.Min(1.5f, Math.Max(1.0f, dpi)));
            int h = Math.Min(desiredH, wa.Height - 100);
            if (h < 480) h = Math.Max(360, wa.Height - 80);
            int w = (int)Math.Round(h * 2.0 / 3.0);
            if (w > wa.Width - 60)
            {
                w = wa.Width - 60;
                h = (int)Math.Round(w * 1.5);
            }
            ClientSize = new Size(w, h);

            view = new WebView2();
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = Color.FromArgb(25, 21, 51);
            view.TabStop = true;
            Controls.Add(view);

            Shown += delegate { view.Focus(); };
            FormClosing += OnFormClosing;
        }

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            await InitWebViewAsync();
        }

        private async Task InitWebViewAsync()
        {
            if (selfTest)
            {
                // Страховка от зависания самопроверки.
                watchdog = new Timer();
                watchdog.Interval = 30000;
                watchdog.Tick += delegate
                {
                    watchdog.Stop();
                    FinishSelfTest("{\"ok\":false,\"stage\":\"timeout\"}");
                };
                watchdog.Start();
            }

            try
            {
                string userData = Path.Combine(Boot.RootDir, "WebView2");
                Directory.CreateDirectory(userData);
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userData, null);
                await view.EnsureCoreWebView2Async(env);

                CoreWebView2 core = view.CoreWebView2;
                CoreWebView2Settings st = core.Settings;
                st.AreDefaultContextMenusEnabled = false;
                st.AreDevToolsEnabled = false;
                st.IsStatusBarEnabled = false;
                st.IsZoomControlEnabled = false;
                st.AreBrowserAcceleratorKeysEnabled = false;
                st.IsPasswordAutosaveEnabled = false;
                st.IsGeneralAutofillEnabled = false;
                st.IsPinchZoomEnabled = false;
                st.IsSwipeNavigationEnabled = false;
                st.IsWebMessageEnabled = false;

                if (selfTest)
                {
                    // В самопроверке не отправляем аналитику на боевой сайт и начинаем с чистого прогресса.
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(
                        "try {" +
                        " localStorage.setItem('brick-flight-analytics-off-v1', '1');" +
                        " localStorage.removeItem('brick-flight-best-v1');" +
                        " localStorage.removeItem('brick-flight-stats-v1');" +
                        " localStorage.removeItem('brick-flight-unlocked-v1');" +
                        " localStorage.removeItem('brick-flight-skin-v1');" +
                        " } catch (e) {}");
                }

                core.SetVirtualHostNameToFolderMapping(
                    Boot.HostName, Boot.WebDir, CoreWebView2HostResourceAccessKind.Allow);
                core.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs ev)
                {
                    string prefix = "https://" + Boot.HostName + "/";
                    if (ev.Uri == null || !ev.Uri.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                        ev.Cancel = true;
                };
                core.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs ev)
                {
                    ev.Handled = true;
                    try
                    {
                        Uri uri;
                        if (ev.Uri != null && Uri.TryCreate(ev.Uri, UriKind.Absolute, out uri) &&
                            uri.Scheme == Uri.UriSchemeHttps &&
                            string.Equals(uri.Host, "kirpich.zakenl2valakas.xyz", StringComparison.OrdinalIgnoreCase))
                        {
                            Process.Start(uri.AbsoluteUri);
                        }
                    }
                    catch { /* внешний браузер недоступен — остаёмся в игре */ }
                };
                core.NavigationCompleted += async delegate(object s, CoreWebView2NavigationCompletedEventArgs ev)
                {
                    if (!ev.IsSuccess)
                    {
                        FailInit(new InvalidOperationException("Навигация не завершена, код: " + ev.WebErrorStatus));
                        return;
                    }
                    view.Focus();
                    try { await core.ExecuteScriptAsync("window.focus(); true"); } catch { }
                    if (selfTest && !selfTestBusy) await RunSelfTestAsync();
                };
                core.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs ev)
                {
                    if (selfTest) FinishSelfTest("{\"ok\":false,\"stage\":\"process\",\"kind\":" + JsonEscape(ev.ProcessFailedKind.ToString()) + "}");
                };

                core.Navigate("https://" + Boot.HostName + "/index.html");
            }
            catch (Exception ex)
            {
                FailInit(ex);
            }
        }

        private void FailInit(Exception ex)
        {
            if (selfTest)
            {
                FinishSelfTest("{\"ok\":false,\"stage\":\"init\",\"error\":" + JsonEscape(ex.ToString()) + "}");
                return;
            }
            string message =
                "Не удалось запустить игровой движок WebView2.\n\n" +
                "Обычно он уже установлен вместе с Microsoft Edge. Если нет — установите компонент " +
                "«Microsoft Edge WebView2 Runtime» с сайта Microsoft.\n\n" +
                "Технические подробности: " + ex.Message + "\n\n" +
                "Открыть игру в обычном браузере?";
            DialogResult answer = MessageBox.Show(this, message, Boot.AppTitle, MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
            if (answer == DialogResult.Yes)
            {
                try
                {
                    Process.Start(new ProcessStartInfo(Path.Combine(Boot.WebDir, "index.html")) { UseShellExecute = true });
                }
                catch { }
            }
            Close();
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            try
            {
                if (watchdog != null) watchdog.Stop();
                if (view != null && view.CoreWebView2 != null)
                    view.CoreWebView2.ExecuteScriptAsync("window.__auto && clearInterval(window.__auto); true");
            }
            catch { }
        }

        // ---------------- Самопроверка собранного exe ----------------

        private async Task<string> Eval(string js)
        {
            return await view.CoreWebView2.ExecuteScriptAsync(js);
        }

        private async Task CaptureShot(string fileName)
        {
            if (baseDir == null) return;
            string path = Path.Combine(baseDir, fileName);
            using (FileStream fs = new FileStream(path, FileMode.Create, FileAccess.ReadWrite, FileShare.None))
            {
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
            }
        }

        private async Task RunSelfTestAsync()
        {
            selfTestBusy = true;
            try
            {
                await Task.Delay(900);

                string menu = await Eval(
                    "JSON.stringify({state: window.__brickGame ? window.__brickGame.state : 'missing'," +
                    " title: document.title, href: location.href, best: window.__brickGame ? window.__brickGame.best : -1," +
                    " hasStartButton: !!document.getElementById('btnStart'), dpr: window.devicePixelRatio," +
                    " viewport: [window.innerWidth, window.innerHeight]," +
                    " protocol: location.protocol, analyticsEnabled: !!(window.KirpichAnalytics && window.KirpichAnalytics.preference)," +
                    " storageWorks: (function(){ try { localStorage.setItem('__t','1'); localStorage.removeItem('__t'); return true; } catch(e) { return false; } })()," +
                    " skinCount: document.getElementById('skinCount').textContent," +
                    " menuCoins: document.getElementById('menuCoins').textContent," +
                    " shopTabs: document.querySelectorAll('.shop-tab').length," +
                    " awardsCount: document.getElementById('awardsCount').textContent})");
                await CaptureShot("selftest-menu.png");

                string collections = await Eval(
                    "(function(){ try {" +
                    " document.getElementById('btnWardrobe').click();" +
                    " var w = document.querySelectorAll('#skinGrid .skin-card').length;" +
                    " var locked = document.querySelectorAll('#skinGrid .skin-card.is-locked').length;" +
                    " var tabs = document.querySelectorAll('.shop-tab').length;" +
                    " document.querySelector('.shop-tab[data-tab=\"accessories\"]').click();" +
                    " var acc = document.querySelectorAll('#skinGrid .skin-card').length;" +
                    " document.querySelector('.shop-tab[data-tab=\"skins\"]').click();" +
                    " var wOpen = window.__brickGame.snapshot().ui.wardrobeOpen;" +
                    " document.getElementById('btnWardrobeClose').click();" +
                    " document.getElementById('btnAwards').click();" +
                    " var ag = document.querySelectorAll('#achList .ach-item').length;" +
                    " var aOpen = window.__brickGame.snapshot().ui.awardsOpen;" +
                    " document.getElementById('btnAwardsClose').click();" +
                    " var back = window.__brickGame.snapshot().ui.startVisible && !window.__brickGame.snapshot().ui.wardrobeVisible;" +
                    " window.__colCheck = {wardrobeCards:w, locked:locked, tabs:tabs, accessories:acc, wardrobeOpened:wOpen, achievements:ag, awardsOpened:aOpen, menuBack:back};" +
                    " return JSON.stringify(window.__colCheck);" +
                    " } catch(e) { return 'ERR ' + e.message; } })()");
                string collectionsCheck = await Eval(
                    "(function(){ var c = window.__colCheck; return !!c && c.wardrobeCards === 9 && c.locked === 8 && c.tabs === 3 && c.accessories === 4 &&" +
                    " c.wardrobeOpened === true && c.achievements === 10 && c.awardsOpened === true && c.menuBack === true &&" +
                    " window.__brickGame.state === 'menu' && window.__brickGame.snapshot().ui.startVisible; })()");

                string started = await Eval(
                    "(function(){ try {" +
                    " var g = window.__brickGame; g.setDebugSeed(7); g.start();" +
                    " window.__auto = setInterval(function() {" +
                    "  var s = g.snapshot(); if (s.state !== 'playing') return;" +
                    "  var o = null;" +
                    "  for (var i = 0; i < s.obstacles.length; i++) { var c = s.obstacles[i]; if (c.x + c.w > s.player.x - 26) { o = c; break; } }" +
                    "  var target = o ? o.laneY : 330;" +
                    "  var off = (o && o.type === 'pigeon') ? 28 : 16;" +
                    "  if (s.player.y > target + off && s.player.vy > -110) g.flap();" +
                    " }, 8); return 'started';" +
                    " } catch(e) { return 'ERR ' + e.message + ' at ' + e.lineno; } })()");

                // Ждём 6 очков: на них появляется первая трещина и открывается силикатный облик.
                for (int i = 0; i < 80; i++)
                {
                    await Task.Delay(250);
                    string sp = await Eval("window.__brickGame.state + ':' + window.__brickGame.score");
                    sp = sp.Trim('"');
                    if (!sp.StartsWith("playing:")) break;
                    int sc;
                    if (int.TryParse(sp.Substring(8), out sc) && sc >= 6) break;
                }
                try { await CaptureShot("selftest-play.png"); } catch { /* скриншот не обязателен для проверки */ }

                string playingOk = await Eval("window.__brickGame.state === 'playing' && window.__brickGame.score >= 6");
                string play = await Eval(
                    "JSON.stringify((function(){ var s = window.__brickGame.snapshot();" +
                    " return {state: s.state, score: s.score, best: s.best, cracks: s.crackLevel, speed: s.speed, activeSkin: s.activeSkin," +
                    " obstacles: s.obstacles.map(function(o){ return o.type; })," +
                    " layout: s.layout}; })())");
                string pauseCheck = await Eval(
                    "(function(){ var g = window.__brickGame; var before = g.snapshot(); g.pause();" +
                    " var p = g.snapshot(); var ok = p.state === 'paused' && p.ui.pauseVisible && p.worldT === before.worldT;" +
                    " g.resume(); return ok + ':' + g.state; })()");

                // Отпускаем автоигрока и ждём естественного падения — проверяем экран поражения.
                await Eval("window.__auto && clearInterval(window.__auto); true");
                for (int i = 0; i < 40; i++)
                {
                    await Task.Delay(250);
                    if (await Eval("window.__brickGame.state === 'gameover'") == "true") break;
                }
                await Task.Delay(300);
                try { await CaptureShot("selftest-over.png"); } catch { }

                string over = await Eval(
                    "JSON.stringify((function(){ var s = window.__brickGame.snapshot();" +
                    " return {state: s.state, score: s.score, lastScore: s.lastScore, best: s.best, newRecord: s.newRecord," +
                    " newlyUnlockedSkins: s.newlyUnlockedSkins, newlyUnlockedAch: s.newlyUnlockedAch, causeText: s.ui.deathCause," +
                    " medals: s.ui.medals, overUnlock: s.ui.overUnlock, overAch: s.ui.overAch, overVisible: s.ui.overVisible," +
                    " stats: s.stats, wardrobeCount: s.ui.wardrobeCount, awardsCount: s.ui.awardsCount, analyticsPreference: !!(window.KirpichAnalytics && window.KirpichAnalytics.preference)}; })())");
                string overOk = await Eval(
                    "(function(){ var s = window.__brickGame.snapshot();" +
                    " return s.state === 'gameover' && s.ui.overVisible && s.best >= 6 && s.newlyUnlockedSkins.indexOf('silicate') >= 0 &&" +
                    " s.ui.medals.length >= 1 && s.ui.overAch.length >= 1 && s.ui.deathCause.length > 10 && s.stats.flights >= 1 &&" +
                    " window.KirpichAnalytics && window.KirpichAnalytics.preference === false; })()");

                bool collectionsOk = collectionsCheck == "true";
                bool ok = playingOk == "true" && overOk == "true" && collectionsOk;
                string json =
                    "{\"ok\":" + (ok ? "true" : "false") +
                    ",\"menu\":" + menu +
                    ",\"collections\":" + collections +
                    ",\"collectionsOk\":" + collectionsCheck +
                    ",\"started\":" + started +
                    ",\"playingOk\":" + playingOk +
                    ",\"play\":" + play +
                    ",\"pauseCheck\":" + pauseCheck +
                    ",\"overOk\":" + overOk +
                    ",\"over\":" + over +
                    ",\"selfTest\":true}";
                FinishSelfTest(json);
            }
            catch (Exception ex)
            {
                FinishSelfTest("{\"ok\":false,\"stage\":\"selftest\",\"error\":" + JsonEscape(ex.ToString()) + "}");
            }
        }

        private void FinishSelfTest(string json)
        {
            if (selfTestFinished) return;
            selfTestFinished = true;
            if (selfTest && Boot.SelfTestPath != null)
            {
                try { File.WriteAllText(Boot.SelfTestPath, json, new UTF8Encoding(false)); } catch { }
            }
            try { if (watchdog != null) watchdog.Stop(); } catch { }
            try { BeginInvoke(new Action(Close)); } catch { try { Close(); } catch { } }
        }

        internal static string JsonEscape(string s)
        {
            if (s == null) return "null";
            StringBuilder sb = new StringBuilder();
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }
    }
}
