#include "online.hpp"
#include <bcrypt.h>
#include <wincrypt.h>
#include <wintrust.h>
#include <softpub.h>
#include <algorithm>
#include <charconv>
#include <ctime>
#include <vector>

namespace online {
namespace {
using Strings = std::vector<string>;
using Bytes = std::vector<BYTE>;

Strings split(const string& s, char sep) {
    Strings fields;
    size_t offset = 0;
    for (;;) {
        const auto next = s.find(sep, offset);
        fields.push_back(s.substr(offset, next - offset));
        if (next == string::npos) return fields;
        offset = next + 1;
    }
}

Strings lines(const string& value, size_t count) {
    auto fields = split(value, '\n');
    require(fields.size() == count + 1 && fields.back().empty());
    fields.pop_back();
    for (const auto& field : fields)
        require(!field.empty() && std::all_of(field.begin(), field.end(), [](char c) { return c > 32 && c <= 126; }));
    return fields;
}

uint64_t number(const string& value, uint64_t max) {
    uint64_t result = 0;
    const char* end = value.data() + value.size();
    const auto parsed = std::from_chars(value.data(), end, result);
    require(parsed.ec == std::errc{} && parsed.ptr == end && result <= max && std::to_string(result) == value);
    return result;
}

std::array<unsigned, 3> version(const string& value) {
    auto parts = split(value, '.');
    require(parts.size() == 3);
    std::array<unsigned, 3> numbers{};
    for (size_t i = 0; i < parts.size(); ++i) numbers[i] = static_cast<unsigned>(number(parts[i], 999999));
    return numbers;
}

Bytes unhex(const string& s, size_t len) {
    require(s.size() == len * 2);
    Bytes bytes(len);
    for (size_t i = 0; i < len; ++i) {
        const auto* start = s.data() + i * 2;
        const auto parsed = std::from_chars(start, start + 2, bytes[i], 16);
        require(parsed.ec == std::errc{} && parsed.ptr == start + 2);
    }
    return bytes;
}

Release readRelease(const string& value, const string& size, const string& hash) {
    version(value);
    unhex(hash, 32);
    const auto len = number(size, 2147483648ULL);
    require(len >= 64);
    return {value, static_cast<DWORD>(len), hash};
}

class Hash {
    BCRYPT_HASH_HANDLE hash = nullptr;
public:
    Hash() {
        require(BCryptCreateHash(BCRYPT_SHA256_ALG_HANDLE, &hash, nullptr, 0, nullptr, 0, 0) >= 0,
                Error::untrusted);
    }
    Hash(const Hash&) = delete;
    Hash& operator=(const Hash&) = delete;
    ~Hash() { BCryptDestroyHash(hash); }
    void update(BYTE* data, DWORD size) const {
        require(BCryptHashData(hash, data, size, 0) >= 0, Error::untrusted);
    }
    Digest finish() const {
        Digest result{};
        require(BCryptFinishHash(hash, result.data(), static_cast<ULONG>(result.size()), 0) >= 0, Error::untrusted);
        return result;
    }
};

void signature(const string& publicKey, const string& payload, const string& seal) {
    auto xy = unhex(publicKey, 64);
    auto signatureBytes = unhex(seal, 64);
    BCRYPT_ECCKEY_BLOB header{BCRYPT_ECDSA_PUBLIC_P256_MAGIC, 32};
    Bytes blob(sizeof(header));
    std::memcpy(blob.data(), &header, sizeof(header));
    blob.insert(blob.end(), xy.begin(), xy.end());
    Hash hash;
    Bytes message(payload.begin(), payload.end());
    hash.update(message.data(), static_cast<ULONG>(message.size()));
    auto digest = hash.finish();
    BCRYPT_KEY_HANDLE key = nullptr;
    require(BCryptImportKeyPair(BCRYPT_ECDSA_P256_ALG_HANDLE, nullptr, BCRYPT_ECCPUBLIC_BLOB,
            &key, blob.data(), static_cast<ULONG>(blob.size()), 0) >= 0, Error::untrusted);
    auto status = BCryptVerifySignature(key, nullptr, digest.data(), static_cast<ULONG>(digest.size()),
                                        signatureBytes.data(), static_cast<ULONG>(signatureBytes.size()), 0);
    BCryptDestroyKey(key);
    require(status >= 0, Error::untrusted);
}

Digest publisher(const wstring& path) {
    WINTRUST_FILE_INFO file{};
    file.cbStruct = sizeof(file);
    file.pcwszFilePath = path.c_str();
    WINTRUST_DATA data{};
    data.cbStruct = sizeof(data);
    data.dwUIChoice = WTD_UI_NONE;
    data.fdwRevocationChecks = WTD_REVOKE_WHOLECHAIN;
    data.dwUnionChoice = WTD_CHOICE_FILE;
    data.pFile = &file;
    data.dwStateAction = WTD_STATEACTION_VERIFY;
    data.dwProvFlags = WTD_REVOCATION_CHECK_CHAIN_EXCLUDE_ROOT | WTD_DISABLE_MD2_MD4;
    GUID trust = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    Digest fingerprint{};
    DWORD size = static_cast<DWORD>(fingerprint.size());
    bool ok = false;
    const auto noWindow = static_cast<HWND>(INVALID_HANDLE_VALUE);
    if (WinVerifyTrust(noWindow, &trust, &data) == ERROR_SUCCESS) {
        auto provider = WTHelperProvDataFromStateData(data.hWVTStateData);
        auto signer = provider ? WTHelperGetProvSignerFromChain(provider, 0, FALSE, 0) : nullptr;
        auto cert = signer ? WTHelperGetProvCertFromChain(signer, 0) : nullptr;
        ok = cert && cert->pCert &&
            CertGetCertificateContextProperty(cert->pCert, CERT_SHA256_HASH_PROP_ID, fingerprint.data(), &size) &&
            size == fingerprint.size();
    }
    data.dwStateAction = WTD_STATEACTION_CLOSE;
    WinVerifyTrust(noWindow, &trust, &data);
    require(ok, Error::untrusted);
    return fingerprint;
}
} // namespace

Config readConfig() {
    const auto resource = FindResourceW(nullptr, MAKEINTRESOURCEW(101), RT_RCDATA);
    require(resource != nullptr);
    const auto length = SizeofResource(nullptr, resource);
    const auto ptr = static_cast<const char*>(LockResource(LoadResource(nullptr, resource)));
    require(ptr && length > 0 && length <= 4096);
    auto fields = lines(string(ptr, length), 10);
    require(fields[0] == "latest" || fields[0] == "fixed");
    require(fields[1] == "release" || fields[1] == "test");
    Config cfg;
    cfg.latest = fields[0] == "latest";
    cfg.test = fields[1] == "test";
    cfg.base = widen(fields[2]);
    cfg.appId = fields[3];
    cfg.name = fields[4];
    require(cfg.name.size() <= 80 && cfg.name.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-._") == string::npos);
    cfg.fixed = readRelease(fields[5], fields[6], fields[7]);
    cfg.channel = fields[8];
    cfg.publicKey = fields[9];
    if (cfg.latest) {
        require(cfg.channel == cfg.name + (cfg.test ? "-test" : "") + "-stable.erb-channel");
        unhex(cfg.publicKey, 64);
    }
    return cfg;
}

Release verifyChannel(const Config& cfg, const string& data) {
    const auto fields = lines(data, 9);
    require(fields[0] == "ERB1-win-x64-stable" && fields[1] == cfg.appId && fields[2] == cfg.name);
    signature(cfg.publicKey, data.substr(0, data.size() - fields[8].size() - 1), fields[8]);
    const auto release = readRelease(fields[3], fields[4], fields[5]);
    const auto now = static_cast<uint64_t>(std::time(nullptr));
    const auto start = number(fields[6], 9999999999);
    const auto end = number(fields[7], 9999999999);
    require(start <= now && end > now && end - start <= 90 * 86400, Error::expired);
    require(version(release.version) >= version(cfg.fixed.version), Error::downgrade);
    return release;
}

wstring ownPath() {
    std::array<wchar_t, 32768> raw{};
    const auto n = GetModuleFileNameW(nullptr, raw.data(), static_cast<DWORD>(raw.size()));
    require(n && n < raw.size());
    return wstring(raw.data(), n);
}

void verifyPackage(const Config& cfg, const Release& release, const wstring& file, HANDLE handle) {
    LARGE_INTEGER size{};
    require(GetFileSizeEx(handle, &size) && size.QuadPart == release.size, Error::untrusted);
    require(SetFilePointerEx(handle, {}, nullptr, FILE_BEGIN) != FALSE, Error::storage);
    Hash hash;
    Bytes buffer(65536);
    for (;;) {
        DWORD got = 0;
        require(ReadFile(handle, buffer.data(), static_cast<DWORD>(buffer.size()), &got, nullptr) != FALSE,
                Error::storage);
        if (!got) break;
        hash.update(buffer.data(), got);
    }
    const auto actual = hash.finish();
    const auto expected = unhex(release.hash, 32);
    require(std::equal(actual.begin(), actual.end(), expected.begin()), Error::untrusted);
    if (!cfg.test) require(publisher(file) == publisher(ownPath()), Error::untrusted);
}
} // namespace online
