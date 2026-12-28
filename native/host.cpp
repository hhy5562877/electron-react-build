#include "installer.hpp"
#include <shlwapi.h>
#include <shellapi.h>
#include <wrl.h>
#include <WebView2.h>
#include <thread>

namespace {
using namespace setup;
using namespace Microsoft::WRL;
constexpr wchar_t page[] = L"https://installer.invalid/index.html";
constexpr auto finished = WM_APP + 1;
constexpr auto fallback = WM_APP + 2;
constexpr auto browse = WM_APP + 3;
constexpr UINT_PTR deadline = 1;

wstring quoted(wstring_view text) {
    wstring json = L"\"";
    for (const auto ch : text) {
        if (ch == L'\\' || ch == L'"') json += L'\\';
        if (ch >= 32) json += ch;
    }
    return json + L"\"";
}

bool trusted(PWSTR uri) {
    const auto matched = uri && wcscmp(uri, page) == 0;
    CoTaskMemFree(uri);
    return matched;
}

wstring choices(const Product& product) {
    wstring json = L"[";
    for (const auto& c : product.components) {
        if (json.size() > 1) json += L",";
        json += L"{\"id\":" + quoted(wstring_view(c.id)) + L",\"label\":" + quoted(wstring_view(c.label)) +
            L",\"selected\":" + (c.selected ? L"true" : L"false") + L"}";
    }
    return json + L"]";
}

struct Host {
    Product product;
    HWND hwnd{};
    ComPtr<ICoreWebView2Environment> environment;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;
    wstring path, phase = L"ready";
    std::thread worker;
    bool ready{}, useNative{}, browsing{};
    DWORD result{}, operation{}, stage{}, workerCode{};

    void failView() const { PostMessageW(hwnd, fallback, 0, 0); }
    bool running() const { return worker.joinable(); }
    bool fit() const {
        RECT rect{};
        return GetClientRect(hwnd, &rect) && !IsRectEmpty(&rect) &&
            SUCCEEDED(controller->put_Bounds(rect));
    }

    bool showView() const {
        return fit() && SUCCEEDED(controller->put_IsVisible(TRUE));
    }

    bool showPage() const {
        ShowWindow(hwnd, SW_SHOWNORMAL);
        // The launcher's STARTUPINFO can override the first ShowWindow call.
        if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
        return IsWindowVisible(hwnd) && !IsIconic(hwnd) && showView();
    }

    void state(wstring_view next, wstring_view error = {}, DWORD code = 0) {
        phase = next;
        const auto msg = L"{\"type\":\"state\",\"phase\":" + quoted(next) +
            L",\"operation\":" + std::to_wstring(operation) + L",\"stage\":" + std::to_wstring(stage) +
            L",\"uninstall\":" + (product.uninstall ? L"true" : L"false") +
            L",\"recovering\":" + (product.recoveryPath().empty() ? L"false" : L"true") +
            L",\"installedVersion\":" + quoted(wstring_view(product.setting(L"ERB_Version"))) +
            L",\"autoLaunch\":" + quoted(wstring_view(product.setting(L"ERB_AutoLaunch"))) +
            L",\"desktopShortcut\":" + quoted(wstring_view(product.setting(L"ERB_DesktopShortcut"))) +
            L",\"requiredMB\":" + std::to_wstring(product.requiredMB) +
            L",\"components\":" + choices(product) +
            L",\"installed\":" + (hasApp(path, product) ? L"true" : L"false") +
            L",\"path\":" + quoted(wstring_view(path)) + L",\"freeMB\":" + std::to_wstring(freeMB(path)) +
            L",\"error\":" + quoted(error) + L",\"code\":\"" + std::to_wstring(code) + L"\"}";
        if (FAILED(view->PostWebMessageAsJson(msg.c_str()))) failView();
    }

    bool check() {
        stage = 1;
        state(L"checking");
        if (!validTarget(path, product)) {
            state(L"error", L"请使用原安装路径或选择本地空目录。", ERROR_BAD_PATHNAME);
            return false;
        }
        if (!product.enoughSpace(path)) {
            state(L"error", L"安装目录或临时目录可用空间不足。", ERROR_DISK_FULL);
            return false;
        }
        return true;
    }

    void begin(bool noDesktop, const wstring& componentFlags) {
        if (!check()) return;
        state(L"installing");
        auto flags = (noDesktop ? L" /S --no-desktop-shortcut" : L" /S") + componentFlags;
        if (product.managed) {
            flags += noDesktop ? L" --erb-desktop=0" : L" --erb-desktop=1";
            flags += L" --erb-hwnd=" + std::to_wstring(reinterpret_cast<UINT_PTR>(hwnd));
        }
        if (!product.machine) flags += L" /D=" + path;
        try {
            worker = std::thread([this, flags] {
                DWORD code = ERROR_PROCESS_ABORTED;
                try { code = install(flags, product.machine); } catch (...) {}
                workerCode = code;
                PostMessageW(hwnd, finished, 0, 0);
            });
        } catch (...) { state(L"error", L"无法创建安装任务。", ERROR_NOT_ENOUGH_MEMORY); }
    }

    void complete() {
        if (!running()) return;
        worker.join();
        const auto code = workerCode;
        result = code;
        if (code) {
            state(L"error", code == ERROR_CANCELLED ? L"已取消管理员授权。" : L"安装未完成，请检查路径、磁盘空间和访问权限。", code);
            return;
        }
        if (!hasApp(path, product)) {
            result = ERROR_FILE_NOT_FOUND;
            state(L"error", L"找不到已安装的程序，请核对安装位置与应用文件名。", result);
            return;
        }
        state(L"success");
    }

    void command(wstring_view name) {
        if (!running() && !browsing && !name.empty() && name.front() == L'#') {
            const auto sep = name.find(L'|');
            if (sep < 2 || sep > 9) return;
            DWORD id = 0;
            for (auto c : name.substr(1, sep - 1)) {
                if (c < L'0' || c > L'9') return;
                id = id * 10 + (c - L'0');
            }
            if (id <= operation) return;
            operation = id;
            name.remove_prefix(sep + 1);
        }
        if (name == L"ready") {
            if (!ready) {
                if (!showPage()) { failView(); return; }
                ready = true;
                KillTimer(hwnd, deadline);
            }
            state(phase);
        } else if (name == L"minimize") ShowWindow(hwnd, SW_MINIMIZE);
        else if (name == L"drag") PostMessageW(hwnd, WM_SYSCOMMAND, SC_MOVE | HTCAPTION, 0);
        else if (!running() && !browsing) {
            if (name == L"close") PostMessageW(hwnd, WM_CLOSE, 0, 0);
            else if (product.uninstall) {
                if (ready && (name == L"remove" || name == L"remove-cache")) {
                    result = name == L"remove" ? 0 : 10;
                    PostMessageW(hwnd, WM_CLOSE, 0, 0);
                }
            }
            else if (name == L"launch" && (phase == L"success" || phase == L"launch-error")) {
                if (launch(path, product)) PostMessageW(hwnd, WM_CLOSE, 0, 0);
                else state(L"launch-error", L"已安装，启动应用失败", ERROR_OPEN_FAILED);
            } else if (name == L"open-directory" && phase == L"launch-error") {
                if (validPath(path) && validTarget(path, product))
                    ShellExecuteW(hwnd, L"open", path.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            } else if (phase != L"success" && phase != L"launch-error" && ready) {
                if (name == L"check") { if (check()) state(L"checked"); }
                else if (name == L"browse" && !product.machine) {
                    browsing = true;
                    PostMessageW(hwnd, browse, 0, 0);
                } else {
                    wstring flags;
                    if (name.substr(0, 2) == L"0|" || name.substr(0, 2) == L"1|") {
                        if (product.managed) flags = name.front() == L'1' ? L" --erb-autolaunch=1" : L" --erb-autolaunch=0";
                        name.remove_prefix(2);
                    }
                    const auto pos = name.find(L':');
                    const auto action = name.substr(0, pos);
                    if (action != L"install" && action != L"install-no-desktop") return;
                    if (pos != wstring_view::npos && !product.choiceFlags(name.substr(pos + 1), flags)) {
                        state(L"error", L"选择的组件无效。", ERROR_INVALID_PARAMETER);
                        return;
                    }
                    begin(action == L"install-no-desktop", flags);
                }
            }
        }
    }

    void pick() {
        if (!browsing) return;
        const auto chosen = chooseFolder(hwnd, product);
        browsing = false;
        if (chosen.empty()) state(L"ready");
        else if (!validTarget(chosen, product)) state(L"error", L"请使用原安装位置或选择本地空目录。", ERROR_BAD_PATHNAME);
        else { path = chosen; state(L"ready"); }
    }

    HRESULT respond(ICoreWebView2WebResourceRequestedEventArgs* args) const {
        ComPtr<ICoreWebView2WebResourceRequest> req;
        PWSTR uri = nullptr;
        if (FAILED(args->get_Request(&req)) || FAILED(req->get_Uri(&uri))) return E_FAIL;
        const auto html = resource(102);
        const bool allowed = trusted(uri) && html;
        ComPtr<IStream> stream;
        if (allowed) stream.Attach(SHCreateMemStream(html.data, html.size));
        constexpr auto headers = L"Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n"
            L"Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
            L"img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'\r\n";
        ComPtr<ICoreWebView2WebResourceResponse> response;
        auto status = environment->CreateWebResourceResponse(stream.Get(), allowed ? 200 : 403,
            allowed ? L"OK" : L"Forbidden", headers, &response);
        return FAILED(status) ? status : args->put_Response(response.Get());
    }

    HRESULT onMessage(ICoreWebView2WebMessageReceivedEventArgs* args) {
        PWSTR uri = nullptr, value = nullptr;
        if (FAILED(args->get_Source(&uri)) || !trusted(uri)) return S_OK;
        if (SUCCEEDED(args->TryGetWebMessageAsString(&value)) && value) {
            if (wcsnlen_s(value, 256) < 256) command(value);
            CoTaskMemFree(value);
        }
        return S_OK;
    }

    bool connect() {
        ComPtr<ICoreWebView2Settings> settings;
        if (FAILED(controller->get_CoreWebView2(&view)) || FAILED(view->get_Settings(&settings)) ||
            FAILED(settings->put_AreDevToolsEnabled(FALSE)) || FAILED(settings->put_AreHostObjectsAllowed(FALSE)) ||
            FAILED(settings->put_AreDefaultContextMenusEnabled(FALSE)) ||
            FAILED(settings->put_IsZoomControlEnabled(FALSE))) return false;
        if (!fit()) return false;
        EventRegistrationToken token{};
        return SUCCEEDED(view->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
                PWSTR uri = nullptr;
                return args->put_Cancel(FAILED(args->get_Uri(&uri)) || !trusted(uri));
            }).Get(), &token)) &&
            SUCCEEDED(view->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
                [this](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) {
                    BOOL success = FALSE;
                    if (!ready && (FAILED(args->get_IsSuccess(&success)) || !success)) failView();
                    return S_OK;
                }).Get(), &token)) &&
            SUCCEEDED(view->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
                [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) {
                    return args->put_Handled(TRUE);
                }).Get(), &token)) &&
            SUCCEEDED(view->AddWebResourceRequestedFilter(L"*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)) &&
            SUCCEEDED(view->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>(
                [this](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) {
                    return respond(args);
                }).Get(), &token)) &&
            SUCCEEDED(view->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>(
                [this](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) {
                    return onMessage(args);
                }).Get(), &token)) &&
            SUCCEEDED(view->Navigate(page));
    }

    void init() {
        path = product.destination();
        const auto data = localData();
        const auto profile = data + L"\\InstallerWebView\\" + product.guid;
        if (data.empty() || !validPath(profile) || !SetTimer(hwnd, deadline, 20000, nullptr)) { failView(); return; }
        auto created = Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [this](HRESULT status, ICoreWebView2Environment* env) -> HRESULT {
                if (FAILED(status) || !env) { failView(); return S_OK; }
                environment = env;
                auto callback = Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                    [this](HRESULT resultCode, ICoreWebView2Controller* control) -> HRESULT {
                        controller = control;
                        if (FAILED(resultCode) || !controller || !connect()) failView();
                        return S_OK;
                    });
                if (FAILED(env->CreateCoreWebView2Controller(hwnd, callback.Get()))) failView();
                return S_OK;
            });
        if (FAILED(CreateCoreWebView2EnvironmentWithOptions(nullptr, profile.c_str(), nullptr, created.Get()))) failView();
    }
};

LRESULT CALLBACK windowProc(HWND hwnd, UINT message, WPARAM w, LPARAM l) {
    if (message == WM_NCCREATE) {
        const auto cs = reinterpret_cast<CREATESTRUCTW*>(l);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
    }
    auto host = reinterpret_cast<Host*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (!host) return DefWindowProcW(hwnd, message, w, l);
    switch (message) {
        case WM_SIZE:
            if (host->ready) {
                if (w == SIZE_MINIMIZED) host->controller->put_IsVisible(FALSE);
                else host->showView();
            }
            return 0;
        case WM_DPICHANGED: {
            const auto rect = reinterpret_cast<RECT*>(l);
            SetWindowPos(hwnd, nullptr, rect->left, rect->top, rect->right - rect->left,
                rect->bottom - rect->top, SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_TIMER:
            if (w != deadline) return DefWindowProcW(hwnd, message, w, l);
            [[fallthrough]];
        case fallback:
            if (!host->ready && !host->running()) {
                host->useNative = true;
                DestroyWindow(hwnd);
            }
            return 0;
        case browse: host->pick(); return 0;
        case WM_APP + 5:
            if (host->running() && w >= 1 && w <= 5) {
                host->stage = static_cast<DWORD>(w);
                host->state(L"installing");
            }
            return 0;
        case finished: host->complete(); return 0;
        case WM_CLOSE:
            if (!host->running() && !host->browsing) DestroyWindow(hwnd);
            return 0;
        case WM_DESTROY:
            if (host->controller) host->controller->Close();
            PostQuitMessage(0);
            return 0;
        default: return DefWindowProcW(hwnd, message, w, l);
    }
}

DWORD run(HINSTANCE instance, const Product& product) {
    Host host;
    host.product = product;
    if (product.uninstall) host.result = ERROR_CANCELLED;
    WNDCLASSW wc{};
    wc.lpfnWndProc = windowProc;
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    wc.lpszClassName = L"ReactInstallerWindow";
    if (!RegisterClassW(&wc)) return ERROR_INVALID_WINDOW_HANDLE;
    const auto dpi = static_cast<int>(GetDpiForSystem());
    const auto width = MulDiv(host.product.width, dpi, 96), height = MulDiv(host.product.height, dpi, 96);
    const auto title = host.product.folder + (product.uninstall ? L" 卸载程序" : L" 安装程序");
    host.hwnd = CreateWindowExW(WS_EX_APPWINDOW, wc.lpszClassName, title.c_str(), WS_POPUP | WS_MINIMIZEBOX,
        (GetSystemMetrics(SM_CXSCREEN) - width) / 2, (GetSystemMetrics(SM_CYSCREEN) - height) / 2,
        width, height, nullptr, nullptr, instance, &host);
    if (!host.hwnd) return ERROR_INVALID_WINDOW_HANDLE;
    host.init();
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (host.running()) host.worker.join();
    return host.useNative ? (product.uninstall ? 2 : install({},product.machine)) : host.result;
}
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32 | LOAD_LIBRARY_SEARCH_USER_DIRS);
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    std::wstring flags;
    setup::Product product;
    if (!product.load()) return ERROR_INVALID_DATA;
    bool direct{};
    if (!setup::arguments(product, flags, direct)) return ERROR_INVALID_PARAMETER;
    TOKEN_ELEVATION elevation{};
    DWORD size{};
    if (!GetTokenInformation(GetCurrentProcessToken(), TokenElevation, &elevation, sizeof(elevation), &size))
        return ERROR_ACCESS_DENIED;
    if (elevation.TokenIsElevated) {
        if (product.uninstall) return 2;
        if (!product.machine) return ERROR_ELEVATION_REQUIRED;
        direct = true;
    }
    if (direct) return static_cast<int>(setup::install(flags,product.machine));
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return product.uninstall ? 2 : static_cast<int>(setup::install({},product.machine));
    const auto code = run(instance, product);
    CoUninitialize();
    return static_cast<int>(code);
}
