# Custom E2B Desktop Template (`2 vCPU / 4 GiB`, AP-Southeast-1)

Why custom instead of stock?
- **Stock E2B Desktop:** `8 vCPU / 8 GiB` = **$0.5328/hr** ($268/mo extra on an orphaned VM)
- **Custom template:** `2 vCPU / 4 GiB` = **$0.1656/hr** (3.2x cheaper → **603.9 hours** on E2B's one-time $100 Hobby credit)

## Build
```bash
export E2B_API_KEY="e2b_..."
pip install e2b e2b-desktop
python infra/e2b-template/template.py
```

## Runtime Guarantees
- Pinned `1280×800 @ 96 DPI` (Anthropic `computer_toolset_20260801` GA image limit compliant)
- AT-SPI2 exports baked in (`GTK_MODULES`, `OOO_FORCE_DESKTOP`, `QT_LINUX_ACCESSIBILITY_ALWAYS_ON`)
- Chrome CDP on `127.0.0.1:9222` with `--force-renderer-accessibility`
- Local daemon bound exclusively to `/tmp/skydive-daemon.sock` (`chmod 0600`)
- Always launched with `timeout=0` and `lifecycle={"on_timeout": "pause", "paused_retention": 1209600}`
