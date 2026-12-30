# Third-party notices / 第三方许可

This project reuses and adapts the English system-prompt wording, long-text
chunking strategy and empty-reply retry pattern from **dsh-chat-translator**
(外贸回复助手 / Trade Reply Assistant), which is distributed under the MIT
License. The original UI was rebuilt from scratch for this standalone desktop
application, and the model transport was replaced with a direct OpenAI-compatible
Chat Completions client.

- Original repository: <https://github.com/davzlcm/dsh-chat-translator>
- Adapted from commit: `1d36ddfeb970fcc525231d0126da40e8e11bb92f`
- License: MIT

The original project's license text follows:

```text
MIT License

Copyright (c) 2026 The chat-translator authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

This application is built with Tauri 2, React and Rust crates. Tauri is
available under the MIT OR Apache-2.0 licenses. React is available under the
MIT license. The exact Rust dependency versions are recorded in
`src-tauri/Cargo.lock`; their respective open-source licenses continue to apply.
The WebView2 runtime is provided by Microsoft and is subject to its own terms.
