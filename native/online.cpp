#include "online.hpp"
#include <commdlg.h>
#include <shlobj.h>
#include <shellapi.h>
#include <vector>

namespace online {
namespace {
class Progress {
    IProgressDialog* dialog = nullptr;
public:
    explicit Progress(bool silent) {
        if (silent) return;
        require(SUCCEEDED(CoCreateInstance(CLSID_ProgressDialog, nullptr, CLSCTX_INPROC_SERVER,
                                           IID_PPV_ARGS(&dialog))), Error::launch);
        dialog->SetTitle(L"在线安装");
        dialog->SetLine(1, L"正在检查安装版本…", FALSE, nullptr);
        dialog->SetCancelMsg(L"正在停止下载…", nullptr);
        if (FAILED(dialog->StartProgressDialog(nullptr, nullptr, PROGDLG_AUTOTIME | PROGDLG_NOMINIMIZE, nullptr))) {
            dialog->Release();
            throw Error::launch;
        }
    }
    Progress(const Progress&) = delete;
    Progress& operator=(const Progress&) = delete;
    ~Progress() {
        if (dialog) {
            dialog->StopProgressDialog();
            dialog->Release();
        }
    }
    IProgressDialog* get() const { return dialog; }
    void check() const { require(!dialog || !dialog->HasUserCancelled(), Error::cancelled); }
};

wstring cacheDir(bool test) {
    if (test) {
        const auto path = ownPath();
        return path.substr(0, path.find_last_of(L'\\')) + L"\\ERB-Test";
    }
    PWSTR raw = nullptr;
    require(SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, KF_FLAG_DEFAULT, nullptr, &raw)), Error::storage);
    std::unique_ptr<wchar_t, decltype(&CoTaskMemFree)> owner(raw, CoTaskMemFree);
    return wstring(raw) + L"\\ERB-WebSetup";
}

Handle openLocal(const wstring& path, DWORD mode, DWORD sharing, DWORD creation, bool folder = false) {
    const auto flags = FILE_FLAG_OPEN_REPARSE_POINT | (folder ? FILE_FLAG_BACKUP_SEMANTICS : 0);
    Handle file(CreateFileW(path.c_str(), mode, sharing, nullptr, creation, flags, nullptr), CloseHandle);
    require(file.get() != INVALID_HANDLE_VALUE && GetFileType(file.get()) == FILE_TYPE_DISK, Error::storage);
    BY_HANDLE_FILE_INFORMATION info{};
    require(GetFileInformationByHandle(file.get(), &info) && !(info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) &&
            (folder ? (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0 :
                     !(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) && info.nNumberOfLinks == 1), Error::storage);
    std::array<wchar_t, 32768> resolved{};
    const auto size = GetFinalPathNameByHandleW(file.get(), resolved.data(), static_cast<DWORD>(resolved.size()), 0);
    require(size && size < resolved.size() && _wcsicmp(resolved.data(), (L"\\\\?\\" + path).c_str()) == 0, Error::storage);
    return file;
}

void copyOffline(const wstring& path, HANDLE destination, DWORD size, const Progress& progress) {
    auto source = openLocal(path, GENERIC_READ, FILE_SHARE_READ, OPEN_EXISTING);
    LARGE_INTEGER length{};
    require(GetFileSizeEx(source.get(), &length) && length.QuadPart == size, Error::untrusted);
    require(SetEndOfFile(destination) != FALSE, Error::storage);
    std::vector<BYTE> bytes(65536);
    for (DWORD pos = 0; pos < size;) {
        progress.check();
        DWORD got = 0, written = 0;
        require(ReadFile(source.get(), bytes.data(), static_cast<DWORD>(bytes.size()), &got, nullptr) && got &&
                WriteFile(destination, bytes.data(), got, &written, nullptr) && got == written, Error::storage);
        pos += written;
        if (progress.get()) progress.get()->SetProgress64(pos, size);
    }
}

void start(const wstring& file, const wstring& directory) {
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION process{};
    require(CreateProcessW(file.c_str(), nullptr, nullptr, nullptr, FALSE, 0, nullptr, directory.c_str(),
                           &startup, &process) != FALSE, Error::launch);
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
}

void prepare(const Config& cfg, const Release& release, const wstring& offline, const Progress& progress, bool silent) {
    const auto dir = cacheDir(cfg.test);
    require(CreateDirectoryW(dir.c_str(), nullptr) || GetLastError() == ERROR_ALREADY_EXISTS, Error::storage);
    const auto folder = openLocal(dir, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, OPEN_EXISTING, true);
    const auto base = dir + L"\\" + widen(release.hash);
    const auto lock = openLocal(base + L".lock", GENERIC_WRITE, 0, OPEN_ALWAYS);
    const auto file = base + L".exe";
    try {
        {
            auto output = openLocal(file, GENERIC_READ | GENERIC_WRITE, 0, OPEN_ALWAYS);
            if (offline.empty()) download(cfg, release, output.get(), progress.get());
            else copyOffline(offline, output.get(), release.size, progress);
        }
        // Block writes and replacement from the start of verification through CreateProcess.
        const auto input = openLocal(file, GENERIC_READ, FILE_SHARE_READ, OPEN_EXISTING);
        progress.check();
        if (progress.get()) progress.get()->SetLine(1, L"正在验证安装包…", FALSE, nullptr);
        verifyPackage(cfg, release, file, input.get());
        progress.check();
        if (!silent) start(file, dir);
    } catch (Error reason) {
        if (reason == Error::untrusted) DeleteFileW(file.c_str());
        throw;
    }
}

wstring chooseFile(const Release& release) {
    std::array<wchar_t, 32768> path{};
    const auto title = L"选择版本 " + widen(release.version) + L" 的完整安装包";
    OPENFILENAMEW picker{};
    picker.lStructSize = sizeof(picker);
    picker.lpstrTitle = title.c_str();
    picker.lpstrFilter = L"完整安装包 (*.exe)\0*.exe\0";
    picker.lpstrFile = path.data();
    picker.nMaxFile = static_cast<DWORD>(path.size());
    picker.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_DONTADDTORECENT;
    require(GetOpenFileNameW(&picker) != FALSE, Error::cancelled);
    return path.data();
}

const wchar_t* reasonText(Error reason) {
    switch (reason) {
    case Error::connection: return L"无法下载，请检查网络连接。";
    case Error::storage: return L"无法写入缓存，请检查磁盘空间或关闭其他安装窗口。";
    case Error::launch: return L"无法启动安装程序。";
    case Error::expired: return L"发布信息已过期或系统时间有误。";
    case Error::downgrade: return L"服务器提供的版本过低。";
    default: return L"安装包或发布信息未通过完整性及信任校验。";
    }
}

void run(const Config& cfg, bool silent, wstring offline) {
    auto release = cfg.fixed;
    for (;;) {
        try {
            Progress progress(silent);
            if (cfg.latest && offline.empty()) release = verifyChannel(cfg, fetchChannel(cfg, progress.get()));
            prepare(cfg, release, offline, progress, silent);
            return;
        } catch (Error reason) {
            if (silent || reason == Error::cancelled) throw;
            const auto prompt = wstring(reasonText(reason)) + L"\n\n是否重新下载？\n选择“否”可使用本地 " +
                                widen(release.version) + L" 完整安装包。";
            const auto result = MessageBoxW(nullptr, prompt.c_str(), L"在线安装", MB_YESNOCANCEL | MB_ICONWARNING);
            if (result == IDYES) offline.clear();
            else if (result == IDNO) offline = chooseFile(release);
            else throw Error::cancelled;
        }
    }
}

int mainImpl() {
    try {
        const auto cfg = readConfig();
        int argc = 0;
        auto argv = CommandLineToArgvW(GetCommandLineW(), &argc);
        std::unique_ptr<void, decltype(&LocalFree)> owner(argv, LocalFree);
        require(argv && argc > 0);
        if (argc == 3 && wstring(argv[1]) == L"--verify-release") {
            const auto file = openLocal(argv[2], GENERIC_READ, FILE_SHARE_READ, OPEN_EXISTING);
            verifyPackage(cfg, cfg.fixed, argv[2], file.get());
        } else if (cfg.test && (argc == 2 || argc == 3) && wstring(argv[1]) == L"--verify-only") {
            run(cfg, true, argc == 3 ? argv[2] : L"");
        } else {
            require(argc == 1);
            run(cfg, false, {});
        }
        return 0;
    } catch (Error reason) {
        return static_cast<int>(reason);
    } catch (...) {
        return static_cast<int>(Error::invalid);
    }
}
} // namespace
} // namespace online

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    if (!SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32 | LOAD_LIBRARY_SEARCH_USER_DIRS) ||
        FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return static_cast<int>(online::Error::launch);
    const auto result = online::mainImpl();
    CoUninitialize();
    return result;
}
