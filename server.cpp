
#include <iostream>
#include <fstream>
#include <sstream>
#include <string>
#include <cstring>
#include <csignal>
#include <sys/socket.h>
#include <netinet/in.h>
#include <unistd.h>
#include <sys/time.h>

// Read PiBerry's CPU temperature in Celsius
double readTemperature() {
    std::ifstream sensor("/sys/class/thermal/thermal_zone0/temp");
    int raw = 0;

    if (!sensor || !(sensor >> raw)) {
        std::cerr << "Cannot read CPU temperature\n";
        return -1.0;
    }

    return raw / 1000.0;
}

// Store cumulative CPU time counters
struct CpuStats {
    unsigned long long idle;
    unsigned long long total;
};

// Read cumulative CPU statistics from the Linux kernel
bool readCpuStats(CpuStats& stats) {
    std::ifstream file("/proc/stat");

    std::string cpu;
    unsigned long long user, nice, system, idle;
    unsigned long long iowait, irq, softirq, steal;

    if (!(file >> cpu >> user >> nice >> system
               >> idle >> iowait >> irq >> softirq >> steal)
        || cpu != "cpu") {
        std::cerr << "Cannot read CPU statistics\n";
        return false;
    }

    stats.idle = idle + iowait;

    stats.total = user + nice + system + idle
                + iowait + irq + softirq + steal;

    return true;
}

// Calculate CPU utilization between consecutive measurements
double calculateCpuUsage() {
    static CpuStats previous{};
    static bool initialized = false;

    CpuStats current{};

    if (!readCpuStats(current)) {
        return -1.0;
    }

    if (!initialized) {
        previous = current;
        initialized = true;
        return -1.0;
    }

    if (current.total <= previous.total ||
        current.idle < previous.idle) {
        previous = current;
        return -1.0;
    }

    unsigned long long totalDelta = current.total - previous.total;
    unsigned long long idleDelta = current.idle - previous.idle;

    previous = current;

    if (idleDelta > totalDelta) {
        return -1.0;
    }

    return 100.0 * (totalDelta - idleDelta) / totalDelta;
}

// Read a static file and construct an HTTP response
std::string serveFile(const std::string& path,
                      const std::string& contentType) {

    std::ifstream file(path, std::ios::binary);

    if (!file) {
        return "HTTP/1.1 404 Not Found\r\n"
               "Content-Length: 0\r\n"
               "Connection: close\r\n\r\n";
    }

    std::ostringstream contents;
    contents << file.rdbuf();

    std::string body = contents.str();

    return std::string("HTTP/1.1 200 OK\r\n") +
           "Content-Type: " + contentType + "\r\n" +
           "Content-Length: " +
           std::to_string(body.size()) + "\r\n" +
           "Connection: close\r\n\r\n" +
           body;
}

int main() {
    // Prevent disconnected clients from terminating the server
    std::signal(SIGPIPE, SIG_IGN);

    // Create a TCP socket
    int serverSocket = socket(AF_INET, SOCK_STREAM, 0);

    if (serverSocket < 0) {
        std::cerr << "Failed to create socket\n";
        return 1;
    }

    // Allow the port to be reused after restarting
    int reuse = 1;
    setsockopt(serverSocket, SOL_SOCKET, SO_REUSEADDR,
               &reuse, sizeof(reuse));

    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = INADDR_ANY;
    address.sin_port = htons(8080);

    // Bind the server to port 8080
    if (bind(serverSocket,
             reinterpret_cast<sockaddr*>(&address),
             sizeof(address)) < 0) {
        perror("bind");
        close(serverSocket);
        return 1;
    }

    // Listen for incoming connections
    if (listen(serverSocket, 5) < 0) {
        perror("listen");
        close(serverSocket);
        return 1;
    }

    std::cout << "PiBerry telemetry server listening on port 8080\n";

    while (true) {
        // Wait for a browser to connect
        int clientSocket = accept(serverSocket, nullptr, nullptr);

        if (clientSocket < 0) {
            continue;
        }

        // Set a receive timeout of 2 seconds
        timeval timeout{};
        timeout.tv_sec = 2;
        timeout.tv_usec = 0;

        setsockopt(clientSocket, SOL_SOCKET, SO_RCVTIMEO,
                   &timeout, sizeof(timeout));

        // Read the HTTP request
        char buffer[2048] = {};
        ssize_t bytesRead = recv(
            clientSocket, buffer, sizeof(buffer) - 1, 0
        );

        if (bytesRead <= 0) {
            close(clientSocket);
            continue;
        }

        // Parse the HTTP request
        std::string request(buffer, bytesRead);
        std::istringstream requestStream(request);

        std::string method;
        std::string path;
        std::string version;

        requestStream >> method >> path >> version;

        // Route requests for static web files
        std::string fileResponse;

        if (method == "GET" && (path == "/" || path == "/index.html")) {
            fileResponse = serveFile("Web/index.html", "text/html");
        }
        else if (method == "GET" && path == "/style.css") {
            fileResponse = serveFile("Web/style.css", "text/css");
        }
        else if (method == "GET" && path == "/dashboard.js") {
            fileResponse = serveFile("Web/dashboard.js", "application/javascript");
        }

        // Send static file response
        if (!fileResponse.empty()) {
            send(clientSocket, fileResponse.c_str(),
                 fileResponse.size(), MSG_NOSIGNAL);

            close(clientSocket);
            continue;
        }

        // Reject unsupported requests
        if (method != "GET" ||
            (path != "/temperature" && path != "/telemetry")) {
            const std::string response =
                "HTTP/1.1 404 Not Found\r\n"
                "Content-Length: 0\r\n"
                "Connection: close\r\n\r\n";

            send(clientSocket, response.c_str(),
                 response.size(), MSG_NOSIGNAL);

            close(clientSocket);
            continue;
        }

        // Retrieve the CPU temperature
        double temperature = readTemperature();

        std::string body;

        if (temperature < 0) {
            body = "{\"error\":\"Sensor unavailable\"}";
        } else if (path == "/telemetry") {
            double cpuUsage = calculateCpuUsage();

            body = "{\"temperature\":" +
                std::to_string(temperature) +
                ",\"cpu_usage\":" +
                (cpuUsage < 0.0
                    ? "null"
                    : std::to_string(cpuUsage)) +
                "}";
        } else {
            body = "{\"temperature\":" +
                std::to_string(temperature) + "}";
        }

        // Build the HTTP response
        std::string response =
            std::string("HTTP/1.1 ") +
            (temperature < 0
                ? "500 Internal Server Error\r\n"
                : "200 OK\r\n") +
            "Content-Type: application/json\r\n"
            "Access-Control-Allow-Origin: *\r\n"
            "Cache-Control: no-store\r\n"
            "Connection: close\r\n"
            "Content-Length: " +
            std::to_string(body.size()) +
            "\r\n\r\n" + body;

        // Send the response to the browser
        send(clientSocket, response.c_str(),
             response.size(), MSG_NOSIGNAL);

        close(clientSocket);
    }

    close(serverSocket);
    return 0;
}
