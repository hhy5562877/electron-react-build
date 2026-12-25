#include "online.hpp"
#include <shlobj.h>
#include <winhttp.h>
#include <vector>

namespace online {
namespace {
using Http = std::unique_ptr<void, decltype(&WinHttpCloseHandle)>;

void checkCancel(IProgressDialog* progress) {
    require(!progress || !progress->HasUserCancelled(), Error::cancelled);
}

template<class Action>
void retry(IProgressDialog* progress, Action action) {
    for (unsigned attempt = 0;; ++attempt) {
        checkCancel(progress);
        try {
            action();
            return;
        } catch (Error reason) {
            checkCancel(progress);
            if (reason != Error::connection || attempt >= 2) throw;
            Sleep(250u << attempt);
        }
    }
}

class Request {
    Http session{nullptr, WinHttpCloseHandle};
    Http connection{nullptr, WinHttpCloseHandle};
    Http request{nullptr, WinHttpCloseHandle};
public:
    Request(const Config& cfg, const string& filename) {
        URL_COMPONENTS url{};
        url.dwStructSize = sizeof(url);
        url.dwHostNameLength = url.dwUrlPathLength = url.dwExtraInfoLength = DWORD(-1);
        url.dwUserNameLength = url.dwPasswordLength = DWORD(-1);
        require(cfg.base.size() <= 1024 && cfg.base.back() == L'/' &&
                WinHttpCrackUrl(cfg.base.c_str(), 0, 0, &url) && url.dwHostNameLength &&
                url.dwUrlPathLength && !url.dwUserNameLength && !url.dwPasswordLength && !url.dwExtraInfoLength);
        const wstring host(url.lpszHostName, url.dwHostNameLength);
        require(cfg.test ? (url.nScheme == INTERNET_SCHEME_HTTP && host == L"127.0.0.1") :
                           url.nScheme == INTERNET_SCHEME_HTTPS);
        const auto path = wstring(url.lpszUrlPath, url.dwUrlPathLength) + widen(filename);
        session.reset(WinHttpOpen(L"ERB WebSetup/1.0",
            cfg.test ? WINHTTP_ACCESS_TYPE_NO_PROXY : WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0));
        require(session && WinHttpSetTimeouts(session.get(), 5000, 6000, 6000, 8000), Error::connection);
        connection.reset(WinHttpConnect(session.get(), host.c_str(), url.nPort, 0));
        require(connection != nullptr, Error::connection);
        request.reset(WinHttpOpenRequest(connection.get(), L"GET", path.c_str(), nullptr,
            WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, cfg.test ? 0 : WINHTTP_FLAG_SECURE));
        DWORD disabled = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
        require(request && WinHttpSetOption(request.get(), WINHTTP_OPTION_DISABLE_FEATURE,
                                             &disabled, sizeof(disabled)), Error::connection);
    }

    bool send(DWORD start = 0, DWORD total = 0) const {
        wstring headers = L"Accept-Encoding: identity\r\nCache-Control: no-cache\r\n";
        if (start) headers += L"Range: bytes=" + std::to_wstring(start) + L"-\r\n";
        require(WinHttpSendRequest(request.get(), headers.c_str(), DWORD(-1), nullptr, 0, 0, 0) &&
                WinHttpReceiveResponse(request.get(), nullptr), Error::connection);
        DWORD code = 0;
        DWORD length = sizeof(code);
        require(WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                                    nullptr, &code, &length, nullptr) != FALSE, Error::connection);
        if (code == HTTP_STATUS_OK) return false;
        require(start && code == HTTP_STATUS_PARTIAL_CONTENT, Error::connection);
        std::array<wchar_t, 128> range{};
        length = sizeof(range);
        const auto expected = L"bytes " + std::to_wstring(start) + L"-" + std::to_wstring(total - 1) +
                              L"/" + std::to_wstring(total);
        require(WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_CONTENT_RANGE, nullptr, range.data(),
                                    &length, nullptr) && expected == range.data(), Error::untrusted);
        return true;
    }

    template<class Sink>
    void read(DWORD limit, IProgressDialog* progress, Sink sink) const {
        std::vector<char> buffer(64 * 1024);
        for (;;) {
            checkCancel(progress);
            DWORD got = 0;
            require(WinHttpReadData(request.get(), buffer.data(), static_cast<DWORD>(buffer.size()), &got) != FALSE,
                    Error::connection);
            checkCancel(progress);
            if (!got) return;
            require(got <= limit, Error::untrusted);
            limit -= got;
            sink(buffer.data(), got);
        }
    }
};
} // namespace

string fetchChannel(const Config& cfg, IProgressDialog* progress) {
    string body;
    retry(progress, [&] {
        body.clear();
        Request request(cfg, cfg.channel);
        request.send();
        request.read(4096, progress, [&](const char* bytes, DWORD got) { body.append(bytes, got); });
    });
    return body;
}

void download(const Config& cfg, const Release& release, HANDLE output, IProgressDialog* progress) {
    const auto file = cfg.name + "-" + release.version + "-Setup.exe";
    if (progress) progress->SetLine(1, (L"正在下载 " + widen(file)).c_str(), FALSE, nullptr);
    retry(progress, [&] {
        LARGE_INTEGER offset{};
        require(SetFilePointerEx(output, {}, &offset, FILE_END) && offset.QuadPart <= release.size, Error::storage);
        auto written = offset.LowPart;
        if (written == release.size) return;
        Request request(cfg, file);
        if (!request.send(written, release.size) && written) {
            // A server without Range support returned the full file.
            require(SetFilePointerEx(output, {}, nullptr, FILE_BEGIN) && SetEndOfFile(output), Error::storage);
            written = 0;
        }
        request.read(release.size - written, progress, [&](const char* data, DWORD size) {
            DWORD count = 0;
            require(WriteFile(output, data, size, &count, nullptr) && count == size, Error::storage);
            written += count;
            if (progress) progress->SetProgress64(written, release.size);
        });
        require(written == release.size, Error::connection);
    });
    require(FlushFileBuffers(output) != FALSE, Error::storage);
}
} // namespace online
