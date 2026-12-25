#!/bin/sh
# Linux gives a program that calls out any free port from 32768 on, also one that the temporary database needs a minute
# later (supabase/config.toml). Then it can't start: "address already in use". These are kept for it.
sudo sysctl -q -w net.ipv4.ip_local_reserved_ports=54320-54329
