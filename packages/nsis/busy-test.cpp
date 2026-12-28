#include <windows.h>
#include <cwchar>

// The installed copy stays running until the harness closes its input pipe.
// The harness copy observes only the window owned by this test's Setup.exe.
int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR args, int) {
    if (!*args) {
        char byte{};
        DWORD count{};
        ReadFile(GetStdHandle(STD_INPUT_HANDLE), &byte, 1, &count, nullptr);
        return count == 1 && byte == 'q' ? 0 : 1;
    }
    const bool restore = *args == '+';
    wchar_t* end{};
    const auto pid = wcstoul(args, &end, 10);
    if (!pid || *end) return ERROR_INVALID_PARAMETER;
    const auto start = GetTickCount64();
    do {
        HWND window{};
        while ((window = FindWindowExW(nullptr, window, L"ReactInstallerWindow", nullptr)) != nullptr) {
            DWORD owner{};
            GetWindowThreadProcessId(window, &owner);
            if (owner == pid && IsIconic(window)) {
                if (restore && !ShowWindowAsync(window, SW_RESTORE)) return 2;
                return 0;
            }
        }
        Sleep(50);
    } while (GetTickCount64() - start < 20000);
    return 3;
}
