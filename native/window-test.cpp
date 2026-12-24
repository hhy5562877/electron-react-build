#include <windows.h>
#include <cwchar>

namespace {
HWND findInstaller(DWORD pid) {
    HWND window = nullptr;
    while ((window = FindWindowExW(nullptr, window, L"ReactInstallerWindow", nullptr)) != nullptr) {
        DWORD owner{};
        GetWindowThreadProcessId(window, &owner);
        if (owner == pid && IsWindowVisible(window)) return window;
    }
    return nullptr;
}

// Sample the modern template's artwork and the background beside the install button.
bool hasContent(HDC dc, int width, int height) {
    const auto art = GetPixel(dc, width / 8, height / 2);
    const auto background = GetPixel(dc, width / 8, height * 3 / 4);
    const auto button = GetPixel(dc, width * 2 / 5, height * 7 / 10);
    return art != CLR_INVALID && background != CLR_INVALID && button != CLR_INVALID &&
        GetBValue(art) > GetRValue(art) + 30 && GetRValue(background) > 220 &&
        GetRValue(button) < 160 && GetBValue(button) > GetRValue(button) + 30;
}

bool painted(HWND window) {
    RECT bounds{};
    const auto child = GetWindow(window, GW_CHILD);
    if (!child || !IsWindowVisible(child) || IsIconic(window) ||
        !GetClientRect(window, &bounds) || IsRectEmpty(&bounds)) return false;

    const auto dc = CreateCompatibleDC(nullptr);
    if (!dc) return false;
    const auto bitmap = CreateBitmap(bounds.right, bounds.bottom, 1, 32, nullptr);
    const auto previous = bitmap ? SelectObject(dc, bitmap) : nullptr;
    const bool ok = previous && PrintWindow(window, dc, PW_RENDERFULLCONTENT) &&
        hasContent(dc, bounds.right, bounds.bottom);
    if (previous) SelectObject(dc, previous);
    if (bitmap) DeleteObject(bitmap);
    DeleteDC(dc);
    return ok;
}

template<typename Check>
bool waitFor(Check check, DWORD timeout) {
    const auto start = GetTickCount64();
    do {
        if (check()) return true;
        Sleep(100);
    } while (GetTickCount64() - start < timeout);
    return false;
}
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR raw, int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    wchar_t* end = nullptr;
    const auto pid = wcstoul(raw, &end, 10);
    if (!pid || pid == MAXDWORD || *end) return ERROR_INVALID_PARAMETER;
    HWND window{};
    if (!waitFor([&] { window = findInstaller(pid); return window && painted(window); }, 20000)) return 1;
    ShowWindowAsync(window, SW_MINIMIZE);
    if (!waitFor([&] { return IsIconic(window); }, 3000)) return 2;
    ShowWindowAsync(window, SW_RESTORE);
    if (!waitFor([&] { return painted(window); }, 5000)) return 3;
    return PostMessageW(window, WM_CLOSE, 0, 0) ? 0 : 4;
}
