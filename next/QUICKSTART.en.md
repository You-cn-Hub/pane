# Pane Next for Windows x64

This guide covers the preview source. Check the version of a downloaded release before using these steps.

The preview offers a portable ZIP and a per-user MSI when built from source. Published releases may differ. The unsigned MSI adds a versioned Start menu entry and saves profiles under %LOCALAPPDATA%/Pane/Profiles. Disable its Send To entry and exit Pane from the tray before uninstalling. Use an MSI for installed updates. Uninstalling leaves profiles in place.

1. For the ZIP, extract the entire portable package into a writable folder. Start Pane-Next.exe. Keep the previous folder. Exit Pane before backing up PaneData.
2. Previous-version discovery checks older sibling profiles of the same type. To switch between installed and portable profiles, select the old PaneData manually. Choose the previous-version preview, take the quick tour, or skip it. Open **··· → 帮助中心** for searchable help in Chinese. Press Ctrl + K for settings.
3. Drag trusted apps into a group. Click to launch, restore or minimize a recognized window. Right-click **结束** terminates a process and can lose unsaved work. Shift + wheel switches Dock groups.
4. Drop files on **文件** to keep references. Dropping on a pinned folder copies directly. For interrupted batches select the original destination and **选未完成**, review, then copy. Enable the file picker (Ctrl + Alt + Shift + F), shake gesture and Explorer Send To entry separately. Stop cancels unpublished items. For interrupted transfers use **核对**. Select one document and use **移动…** for a confirmed same-volume move. **撤销** moves it back if both locations are still safe.
5. In **消息 → 来源**, choose notification sources. Opening an item updates Pane's own read state after Windows accepts the launch. Keep Windows Notification Center enabled when disabling banners.
6. In **文件 → ＋ → 记笔记**, choose a folder. Body search is opt-in and limited to UTF-8 Markdown up to 1 MiB per file and 32 MiB per search. Review the target and preview before appending.
7. Search settings for **费用** to view Codex quota, record subscription windows, or import individual OpenAI Costs or Completions Usage response pages. Check the scope of each record.
8. **AI 互联中心** requires trusted local A2A 1.0 JSON-RPC endpoints with streaming. Verify both addresses and task texts before dispatch. An agent may use paid services. GPT and Muse interoperability has not been verified.

9. **··· → 剪贴板历史** opens clipboard history. Configure excluded process names before opting in. Pause before copying secrets. Local encrypted history keeps up to 200 recent entries for seven days and retains favorites. Turning it off preserves existing entries. Use **全部清空** to clear them.
