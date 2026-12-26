# Hetzner Singapore 60 FPS WebRTC Escape Hatch

Switch here only when:
- Active usage exceeds ~100 hrs/mo steady, OR
- Heavy scrolling / video playback exceeds noVNC (~120 Mbps peak under heavy motion vs ~2.5 Mbps H.264 WebRTC).

Trade-offs vs. E2B Desktop AP-Southeast-1:
- **Gains:** 60 FPS H.264/VP8 WebRTC, zero 1-hour rollover resets, 80 GB persistent NVMe.
- **Costs:** Loses Firecracker dedicated kernel isolation (CPX disables nested VM-x/AMD-V), requires managing OS patches + UDP firewall rules (`59100-59120/udp`).
