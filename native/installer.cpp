#include "installer.hpp"
#include <bcrypt.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <wrl/client.h>
#include <array>
#include <sstream>
#include <memory>
#include <algorithm>

namespace setup {
using Microsoft::WRL::ComPtr;
using Handle = std::unique_ptr<void, decltype(&CloseHandle)>;
constexpr auto invalidFile = INVALID_FILE_ATTRIBUTES;

Resource resource(WORD id) {
    auto info = FindResourceW(nullptr, MAKEINTRESOURCEW(id), RT_RCDATA);
    if (!info) return {};
    auto data = LoadResource(nullptr, info);
    if (!data) return {};
    return {static_cast<BYTE*>(LockResource(data)), SizeofResource(nullptr, info)};
}

static bool loadComponents(Product& product, std::wistringstream& lines) {
    wstring entry;
    std::getline(lines, entry);
    while (std::getline(lines, entry)) {
        if (product.components.size() >= 8) return false;
        std::wistringstream row(entry);
        Component c;
        wstring choice;
        if (!std::getline(row, c.id, L'\t') || !std::getline(row, c.label, L'\t') ||
            !std::getline(row, choice) || c.id.empty() || c.id.size() > 24 || c.label.empty() ||
            c.id.find_first_not_of(L"abcdefghijklmnopqrstuvwxyz0123456789_-") != wstring::npos ||
            (choice != L"1" && choice != L"0")) return false;
        c.selected = choice == L"1";
        const auto value = product.setting(L"ERB_" + c.id);
        if (value == L"1" || value == L"0") c.selected = value == L"1";
        product.components.push_back(c);
    }
    return true;
}

bool Product::choiceFlags(wstring_view list, wstring& flags) const {
    std::vector<wstring_view> ids;
    while (!list.empty()) {
        const auto pos = list.find(L',');
        const auto id = list.substr(0, pos);
        if (id.empty() || std::find(ids.begin(), ids.end(), id) != ids.end() ||
            std::none_of(components.begin(), components.end(), [id](const Component& c) { return id == c.id; })) return false;
        ids.push_back(id);
        if (pos == wstring_view::npos) break;
        list.remove_prefix(pos + 1);
        if (list.empty()) return false;
    }
    for (const auto& c : components) {
        const auto selected = std::find(ids.begin(), ids.end(), wstring_view(c.id)) != ids.end();
        flags += L" --erb-" + c.id + (selected ? L"=1" : L"=0");
    }
    return true;
}

bool Product::load() {
    const auto bin = resource(101);
    if (!bin || bin.size % sizeof(wchar_t) || bin.size > 4096) return false;
    std::wistringstream lines(wstring(reinterpret_cast<wchar_t*>(bin.data), bin.size / sizeof(wchar_t)));
    if (!std::getline(lines, guid) || !std::getline(lines, exe) ||
        !std::getline(lines, folder) || !(lines >> width >> height >> requiredMB >> machine >> managed >> uninstall) ||
        requiredMB == 0 || requiredMB > 9999999 || (machine && (!managed || uninstall))) return false;
    return guid.size() == 36 && guid.find_first_not_of(L"0123456789abcdefABCDEF-") == wstring::npos &&
        width >= 240 && width <= 2400 && height >= 240 && height <= 2400 && !folder.empty() &&
        exe.size() > 4 && _wcsicmp(exe.c_str() + exe.size() - 4, L".exe") == 0 &&
        (folder + exe).find_first_of(L"\\/:*?\"<>|\r\n") == wstring::npos && folder != L"." && folder != L".." &&
        loadComponents(*this, lines);
}

static wstring knownFolder(REFKNOWNFOLDERID id) {
    PWSTR raw = nullptr;
    if (FAILED(SHGetKnownFolderPath(id, 0, nullptr, &raw))) return {};
    wstring result(raw);
    CoTaskMemFree(raw);
    return result;
}

wstring localData() { return knownFolder(FOLDERID_LocalAppData); }

bool validPath(const wstring& path) {
    if (path.size() < 4 || path.size() > 220 || path.substr(1, 2) != L":\\" ||
        path.find_first_of(L"\":*?<>|/", 2) != wstring::npos ||
        GetDriveTypeW(path.substr(0, 3).c_str()) != DRIVE_FIXED) return false;
    for (auto ch : path) if (ch < 32) return false;
    size_t start = 3;
    for (;;) {
        const auto end = path.find(L'\\', start);
        const auto part = path.substr(start, end - start);
        if (part.empty() || part.back() == L'.' || part.back() == L' ') return false;
        auto attrs = GetFileAttributesW(path.substr(0, end).c_str());
        if (attrs == invalidFile) {
            const auto err = GetLastError();
            if (err != ERROR_FILE_NOT_FOUND && err != ERROR_PATH_NOT_FOUND) return false;
        } else if (!(attrs & FILE_ATTRIBUTE_DIRECTORY) || (attrs & FILE_ATTRIBUTE_REPARSE_POINT)) return false;
        if (end == wstring::npos) return true;
        start = end + 1;
    }
}

bool hasApp(const wstring& path, const Product& product) {
    if (!validPath(path)) return false;
    auto attrs = GetFileAttributesW((path + L"\\" + product.exe).c_str());
    return attrs != invalidFile && !(attrs & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT));
}

static wstring readSetting(HKEY root, const wstring& key, const wstring& name) {
    for (auto view : {RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY}) {
        wchar_t value[MAX_PATH]{};
        DWORD size = sizeof(value);
        if (RegGetValueW(root, key.c_str(), name.c_str(), RRF_RT_REG_SZ | view,
            nullptr, value, &size) == ERROR_SUCCESS) return value;
    }
    return {};
}

wstring Product::recoveryPath() const {
    if (!managed || uninstall) return {};
    const auto key = L"Software\\ERB\\Transactions\\" + guid;
    const auto phase = readSetting(hive(), key, L"Phase");
    if (phase != L"staging" && phase != L"switching" && phase != L"registering" && phase != L"committed") return {};
    const auto path = readSetting(hive(), key, L"Path");
    return validPath(path) ? path : wstring{};
}

wstring Product::setting(const wstring& name) const {
    if (managed && !uninstall) {
        const auto key = L"Software\\ERB\\Transactions\\" + guid;
        if (readSetting(hive(), key, L"Phase") == L"registering" && readSetting(hive(), key, L"Upgrade") == L"1")
            return readSetting(hive(), key + L"\\Install", name);
    }
    return readSetting(hive(), L"Software\\" + guid, name);
}

wstring Product::desktopChoice() const {
    const auto saved = setting(L"ERB_DesktopShortcut");
    if (!saved.empty() || !managed || uninstall || setting(L"InstallLocation").empty()) return saved;
    // Older managed installers only persisted ShortcutName. Use the same
    // per-scope desktop as NSIS to preserve a deleted link on upgrade.
    auto name = setting(L"ShortcutName");
    if (name.empty()) name = exe.substr(0, exe.size() - 4);
    const auto desktop = knownFolder(machine ? FOLDERID_PublicDesktop : FOLDERID_Desktop);
    if (desktop.empty() || name.find_first_of(L"\\/:*?\"<>|") != wstring::npos) return L"0";
    const auto attrs = GetFileAttributesW((desktop + L"\\" + name + L".lnk").c_str());
    return attrs != invalidFile && !(attrs & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) ? L"1" : L"0";
}

wstring Product::existing() const {
    const auto pending = recoveryPath();
    if (!pending.empty()) return pending;
    auto path = setting(L"InstallLocation");
    return hasApp(path, *this) ? path : wstring{};
}

wstring Product::destination() const {
    if (machine) {
        auto root = knownFolder(FOLDERID_ProgramFilesX64);
        return root.empty() ? wstring{} : root + L"\\" + folder;
    }
    auto existingPath = existing();
    if (!existingPath.empty()) return existingPath;
    auto base = localData();
    return base.empty() ? wstring{} : base + L"\\Programs\\" + folder;
}

bool validTarget(const wstring& path, const Product& product) {
    if (!validPath(path) || path.size() + product.exe.size() > MAX_PATH - 2) return false;
    const auto current = product.existing();
    if (!current.empty()) return _wcsicmp(current.c_str(), path.c_str()) == 0;
    if (GetFileAttributesW(path.c_str()) == invalidFile) return true;
    WIN32_FIND_DATAW item{};
    const auto it = FindFirstFileW((path + L"\\*").c_str(), &item);
    if (it == INVALID_HANDLE_VALUE) return GetLastError() == ERROR_FILE_NOT_FOUND;
    bool empty = true;
    do {
        if (wcscmp(item.cFileName, L".") && wcscmp(item.cFileName, L"..")) { empty = false; break; }
    } while (FindNextFileW(it, &item));
    const auto error = GetLastError();
    FindClose(it);
    return empty && error == ERROR_NO_MORE_FILES;
}

ULONGLONG freeMB(const wstring& path) {
    ULARGE_INTEGER bytes{};
    if (!validPath(path) || !GetDiskFreeSpaceExW(path.substr(0, 3).c_str(), &bytes, nullptr, nullptr)) return 0;
    return bytes.QuadPart / (1024 * 1024);
}

bool Product::enoughSpace(const wstring& path) const {
    const auto data = localData();
    const auto payload = resource(103);
    if (!payload || data.empty() || !validPath(path)) return false;
    const ULONGLONG reserve = 32 + 2ULL * ((payload.size + 1048575ULL) / 1048576ULL);
    if (towupper(data.front()) == towupper(path.front())) return freeMB(path) >= requiredMB + reserve;
    return freeMB(path) >= requiredMB && freeMB(data) >= reserve;
}

wstring chooseFolder(HWND parent, const Product& product) {
    ComPtr<IFileOpenDialog> dialog;
    if (FAILED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER,
        IID_PPV_ARGS(&dialog)))) return {};
    DWORD options{};
    if (FAILED(dialog->GetOptions(&options)) || FAILED(dialog->SetOptions(options | FOS_PICKFOLDERS |
        FOS_FORCEFILESYSTEM | FOS_DONTADDTORECENT)) || FAILED(dialog->Show(parent))) return {};
    ComPtr<IShellItem> item;
    PWSTR raw = nullptr;
    if (FAILED(dialog->GetResult(&item)) || FAILED(item->GetDisplayName(SIGDN_FILESYSPATH, &raw))) return {};
    wstring path(raw);
    CoTaskMemFree(raw);
    if (!path.empty() && path.back() != L'\\') path += L'\\';
    return path + product.folder;
}

bool arguments(const Product& product, wstring& flags, bool& direct) {
    int count{};
    const auto argv = CommandLineToArgvW(GetCommandLineW(), &count);
    if (!argv) return false;
    std::unique_ptr<void, decltype(&LocalFree)> freeArgs(argv, LocalFree);
    direct = count > 1;
    for (int i = 1; i < count; ++i) {
        const wstring arg(argv[i]);
        if (product.uninstall) return false;
        if (product.machine && (arg == L"--force-run" || arg == L"/currentuser" || arg.substr(0, 3) == L"/D=")) return false;
        if (arg == L"--native" && count == 2) return true;
        if (arg.substr(0, 13) == L"--components=") {
            if (!product.choiceFlags(wstring_view(arg).substr(13), flags)) return false;
            continue;
        }
        if (arg.substr(0, 3) == L"/D=") {
            wstring path = arg.substr(3);
            while (++i < count) path += L" " + wstring(argv[i]);
            if (!validTarget(path, product)) return false;
            flags += L" /D=" + path;
            return true;
        }
        if (arg != L"/S" && arg != L"--updated" && arg != L"--force-run" &&
            arg != L"--no-desktop-shortcut" && arg != L"--keep-shortcuts" && arg != L"/currentuser") return false;
        flags += L" " + arg;
    }
    return true;
}

static Handle spawn(const wstring& exe, const wstring& flags, const wstring& cwd) {
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    auto command = L"\"" + exe + L"\"" + flags;
    if (!CreateProcessW(exe.c_str(), command.data(), nullptr, nullptr, FALSE, 0, nullptr,
        cwd.c_str(), &si, &pi)) return Handle(nullptr, CloseHandle);
    CloseHandle(pi.hThread);
    return Handle(pi.hProcess, CloseHandle);
}

bool launch(const wstring& path, const Product& product) {
    if (!hasApp(path, product)) return false;
    return static_cast<bool>(spawn(path + L"\\" + product.exe, {}, path));
}

struct TempPayload {
    wstring dir, file;
    bool create() {
        GUID id{};
        wchar_t suffix[40]{};
        auto data = localData();
        if (data.empty() || FAILED(CoCreateGuid(&id)) || !StringFromGUID2(id, suffix, 40)) return false;
        auto folder = data + L"\\Setup-" + suffix;
        if (!validPath(folder) || !CreateDirectoryW(folder.c_str(), nullptr)) return false;
        dir = folder;
        file = dir + L"\\installer.exe";
        return true;
    }
    ~TempPayload() {
        if (!file.empty()) DeleteFileW(file.c_str());
        if (!dir.empty()) RemoveDirectoryW(dir.c_str());
    }
};

static bool writePayload(const wstring& file, Resource payload) {
    auto handle = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (handle == INVALID_HANDLE_VALUE) return false;
    Handle guard(handle, CloseHandle);
    DWORD written{};
    return WriteFile(handle, payload.data, payload.size, &written, nullptr) && written == payload.size;
}

static bool verifyPayload(HANDLE file, DWORD size) {
    const auto hash = resource(104);
    LARGE_INTEGER actual{};
    if (!hash || hash.size != 32 || !GetFileSizeEx(file, &actual) || actual.QuadPart != size) return false;
    Handle mapping(CreateFileMappingW(file, nullptr, PAGE_READONLY, 0, 0, nullptr), CloseHandle);
    if (!mapping) return false;
    auto bytes = static_cast<BYTE*>(MapViewOfFile(mapping.get(), FILE_MAP_READ, 0, 0, 0));
    if (!bytes) return false;
    std::array<BYTE, 32> digest{};
    const auto status = BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0, bytes, size, digest.data(), 32);
    UnmapViewOfFile(bytes);
    return status == 0 && memcmp(digest.data(), hash.data, 32) == 0;
}

static Handle elevated(const TempPayload& temp, const wstring& flags) {
    SHELLEXECUTEINFOW info{};
    info.cbSize = sizeof(info);
    info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    info.lpVerb = L"runas";
    info.lpFile = temp.file.c_str();
    info.lpParameters = flags.c_str();
    info.lpDirectory = temp.dir.c_str();
    info.nShow = SW_SHOWNORMAL;
    if (!ShellExecuteExW(&info)) return Handle(nullptr, CloseHandle);
    return Handle(info.hProcess, CloseHandle);
}

DWORD install(const wstring& flags, bool machine) {
    auto payload = resource(103);
    TempPayload temp;
    if (!payload || !temp.create() || !writePayload(temp.file, payload)) return ERROR_WRITE_FAULT;
    // Keep the verified file open without write/delete sharing through process exit.
    auto file = CreateFileW(temp.file.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    if (file == INVALID_HANDLE_VALUE) return ERROR_READ_FAULT;
    Handle lock(file, CloseHandle);
    if (!verifyPayload(file, payload.size)) return ERROR_CRC;
    auto process = machine ? elevated(temp, flags) : spawn(temp.file, flags, temp.dir);
    if (!process) return GetLastError() == ERROR_CANCELLED ? ERROR_CANCELLED : ERROR_OPEN_FAILED;
    DWORD code{};
    if (WaitForSingleObject(process.get(), INFINITE) != WAIT_OBJECT_0 ||
        !GetExitCodeProcess(process.get(), &code)) return ERROR_PROCESS_ABORTED;
    return code;
}
}
