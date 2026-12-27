
# Compiler configuration
CXX = g++
CXXFLAGS = -std=c++17 -Wall -Wextra -O2

# SDL2 configuration
SDL_CFLAGS = $(shell sdl2-config --cflags)
SDL_LIBS = $(shell sdl2-config --libs)

# Build all executables
all: telemetry collector dashboard server

# Build the telemetry program
telemetry: main.cpp
	$(CXX) $(CXXFLAGS) main.cpp -o telemetry

# Build the collector
collector: collector.cpp
	$(CXX) $(CXXFLAGS) collector.cpp -o collector

# Build the native SDL2 dashboard
dashboard: dashboard.cpp
	$(CXX) $(CXXFLAGS) $(SDL_CFLAGS) dashboard.cpp -o dashboard $(SDL_LIBS)

# Build the HTTP server
server: server.cpp
	$(CXX) $(CXXFLAGS) server.cpp -o server -pthread

# Remove compiled executables
clean:
	rm -f telemetry collector dashboard server

.PHONY: all clean