#include <windows.h>
#include <string_view>

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR raw, int) {
    std::wstring_view args(raw);
    if (args.empty()) return 13;
    if (args == L"/S --updated --force-run") return 42;
    if (args == L"/S /D=C:\\测试 安装目录") return 43;
    if (args.find(L"/S --no-desktop-shortcut --erb-samples=1 --erb-music=0 /D=") == 0) return 19;
    return 1;
}
