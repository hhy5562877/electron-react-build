#pragma once
#include <windows.h>
#include <string>
#include <string_view>
#include <vector>

namespace setup {
using std::wstring;
using std::wstring_view;
struct Resource {
    BYTE* data{};
    DWORD size{};
    explicit operator bool() const { return data != nullptr && size > 0; }
};
Resource resource(WORD id);

struct Component {
    wstring id, label;
    bool selected{};
};

struct Product {
    wstring guid, exe, folder;
    std::vector<Component> components;
    int width{}, height{};
    unsigned requiredMB{};
    bool machine{}, managed{}, uninstall{};
    HKEY hive() const { return machine ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER; }
    wstring setting(const wstring& key) const;
    wstring desktopChoice() const;
    wstring recoveryPath() const;
    bool enoughSpace(const wstring& path) const;
    bool load();
    wstring existing() const;
    wstring destination() const;
    bool choiceFlags(wstring_view list, wstring& flags) const;
};

bool validPath(const wstring& path);
bool validTarget(const wstring& path, const Product& product);
bool hasApp(const wstring& path, const Product& product);
ULONGLONG freeMB(const wstring& path);
wstring chooseFolder(HWND parent, const Product& product);
wstring localData();
bool arguments(const Product& product, wstring& flags, bool& direct);
DWORD install(const wstring& flags, bool machine);
bool launch(const wstring& path, const Product& product);
}
