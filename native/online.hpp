#pragma once
#include <windows.h>
#include <array>
#include <memory>
#include <string>

struct IProgressDialog;
namespace online {
using std::string;
using std::wstring;
using Handle = std::unique_ptr<void, decltype(&CloseHandle)>;
using Digest = std::array<unsigned char, 32>;

struct Release {
    string version;
    DWORD size = 0;
    string hash;
};
struct Config {
    bool test = false;
    bool latest = false;
    wstring base;
    string appId;
    string name;
    Release fixed;
    string channel;
    string publicKey;
};

enum class Error : int { invalid = 11, connection, untrusted, storage, cancelled, launch, expired, downgrade };
inline void require(bool ok, Error err = Error::invalid) {
    if (!ok) throw err;
}
inline wstring widen(const string& ascii) { return wstring(ascii.begin(), ascii.end()); }
Config readConfig();
Release verifyChannel(const Config& cfg, const string& data);
void verifyPackage(const Config& cfg, const Release& release, const wstring& file, HANDLE handle);
wstring ownPath();
string fetchChannel(const Config& cfg, IProgressDialog* progress);
void download(const Config& cfg, const Release& release, HANDLE output, IProgressDialog* progress);
} // namespace online
