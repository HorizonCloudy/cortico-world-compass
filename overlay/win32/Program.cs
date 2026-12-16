using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Forms = System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 1 || !Regex.IsMatch(args[0], @"^http://127\.0\.0\.1(?=[:/?#]|$)")
            || !Uri.TryCreate(args[0], UriKind.Absolute, out var url)
            || url.Scheme != Uri.UriSchemeHttp || url.Host != "127.0.0.1" || url.UserInfo.Length != 0)
            return 1;

        // Use temporary browser data. Favorites are persisted by the local World.
        var profile = Path.Combine(Path.GetTempPath(), "extension-compass-webview-" + Guid.NewGuid().ToString("N"));
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        app.Startup += async (_, _) =>
        {
            try
            {
                var view = new WebView2CompositionControl { DefaultBackgroundColor = System.Drawing.Color.Transparent };
                var window = new Window
                {
                    Title = "扩展指南针箱庭",
                    WindowStyle = WindowStyle.None,
                    ResizeMode = ResizeMode.NoResize,
                    AllowsTransparency = true,
                    Background = Brushes.Transparent,
                    Topmost = true,
                    ShowInTaskbar = false,
                    ShowActivated = false,
                    Opacity = 0,
                    Content = view
                };
                window.PreviewKeyDown += (_, e) =>
                {
                    if (e.Key == System.Windows.Input.Key.F4 &&
                        System.Windows.Input.Keyboard.Modifiers.HasFlag(System.Windows.Input.ModifierKeys.Alt))
                    {
                        e.Handled = true;
                        window.Close();
                    }
                };
                window.Closed += (_, _) =>
                {
                    view.Dispose();
                    app.Shutdown();
                };
                var area = Forms.Screen.FromPoint(Forms.Cursor.Position).WorkingArea;
                var dpi = VisualTreeHelper.GetDpi(window);
                var width = Math.Min((int)(1440 * dpi.DpiScaleX), (int)(area.Width * .97));
                var height = Math.Min((int)(1020 * dpi.DpiScaleY), (int)(area.Height * .97));
                var handle = new WindowInteropHelper(window).EnsureHandle();
                const int extendedStyle = -20;
                const int toolWindow = 0x80;
                SetWindowLong(handle, extendedStyle, GetWindowLong(handle, extendedStyle) | toolWindow);

                window.Show();
                SetWindowPos(handle, IntPtr.Zero, area.X + (area.Width - width) / 2,
                    area.Y + (area.Height - height) / 2, width, height, 0x14); // NOZORDER | NOACTIVATE

                var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
                await view.EnsureCoreWebView2Async(environment);
                var web = view.CoreWebView2;
                bool SameOrigin(string address) =>
                    Uri.TryCreate(address, UriKind.Absolute, out var next)
                    && next.Scheme == url.Scheme && next.Host == url.Host && next.Port == url.Port
                    && next.UserInfo.Length == 0;

                web.Settings.AreDevToolsEnabled = false;
                web.Settings.AreBrowserAcceleratorKeysEnabled = false;
                web.Settings.AreDefaultContextMenusEnabled = false;
                web.NavigationStarting += (_, e) =>
                {
                    if (SameOrigin(e.Uri)) return;
                    e.Cancel = true;
                    if (e.IsUserInitiated) OpenExternal(e.Uri);
                };
                web.FrameNavigationStarting += (_, e) => e.Cancel = !SameOrigin(e.Uri);
                web.NewWindowRequested += (_, e) =>
                {
                    e.Handled = true;
                    if (e.IsUserInitiated) OpenExternal(e.Uri);
                };
                web.DownloadStarting += (_, e) =>
                {
                    // Local blob downloads are produced by the shared browser client.
                    var uri = e.DownloadOperation.Uri;
                    if (!SameOrigin(uri) && !uri.StartsWith("blob:" + url.GetLeftPart(UriPartial.Authority) + "/",
                        StringComparison.Ordinal))
                        e.Cancel = true;
                };
                web.NavigationCompleted += (_, e) =>
                {
                    if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                        app.Shutdown(1);
                };
                web.ProcessFailed += (_, _) => app.Shutdown(1);
                var ready = false;
                web.WebMessageReceived += (_, e) =>
                {
                    if (!SameOrigin(e.Source)) return;
                    switch (e.WebMessageAsJson)
                    {
                        case "\"ready\"" when !ready:
                            ready = true;
                            window.Opacity = 1;
                            window.Activate();
                            Console.Out.Write("READY\n");
                            Console.Out.Flush();
                            break;
                        case "\"close\"":
                            window.Close();
                            break;
                    }
                };
                web.Navigate(url.AbsoluteUri);
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error);
                app.Shutdown(1);
            }
        };
        try { return app.Run(); }
        finally
        {
            try { Directory.Delete(profile, recursive: true); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    private static void OpenExternal(string address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var link) || link.Scheme != Uri.UriSchemeHttps ||
            link.UserInfo.Length != 0) return;
        try { Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { }
    }

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
    private static extern int SetWindowLong(IntPtr window, int index, int value);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
}
