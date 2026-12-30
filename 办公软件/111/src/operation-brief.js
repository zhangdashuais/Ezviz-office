// Same read-only summary control for product reports and monitor snapshots.
(() => {
  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  async function request(body) {
    const response = await fetch("/api/operation-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(85000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.summary?.headline) {
      throw new Error(data.error || (response.status === 404
        ? "请重新启动本地工作台服务，启用 Gemini 总结。"
        : "暂时无法获取总结，请重试。"));
    }
    return data;
  }

  function format({ headline, findings, actions }) {
    return [headline, ...findings.map(text => "• " + text),
      ...(actions.length ? ["", "建议下一步", ...actions.map((text, i) => (i + 1) + ". " + text)] : [])
    ].join("\n");
  }

  // Only send complete detail lines. Totals always cover the entire scope.
  function compact(header, rows) {
    const lines = [header];
    let length = header.length;
    for (const row of rows) {
      if (length + row.length > 8900) break;
      length += row.length + 1;
      lines.push(row);
    }
    const omitted = rows.length - lines.length + 1;
    if (omitted) lines.push("仅展示优先明细，另有 " + omitted + " 条省略。不得由样本推算总数。");
    return { text: lines.join("\n"), omitted };
  }

  function controller() {
    let current;
    function mount(host, report) {
      if (!host) return;
      if (!report) {
        host.replaceChildren();
        current = null;
        return;
      }
      const { body, label, metrics, omitted, details } = report;
      const key = JSON.stringify(body);
      // Monitor redraws on refresh. Move the existing view, including any pending request.
      if (current?.key === key) {
        if (current.node.parentElement !== host) host.replaceChildren(current.node);
        return;
      }
      const node = element("section", null, "brief");
      current = { key, node };
      const head = element("div", null, "brief-line");
      const info = element("div");
      info.append(element("strong", label));
      const status = element("div", null, "brief-meta");
      status.setAttribute("role", "status");
      const scope = omitted ? "优先提取异常，省略 " + omitted + " 条明细 · " : "";
      status.textContent = scope + "点击后向 Gemini 发送精简信息 · " + body.text.length.toLocaleString() + " 字符";
      info.append(status);
      const run = element("button", "Gemini 总结", "brief-run");
      run.type = "button";
      head.append(info, run);
      node.append(head);
      for (const [title, list] of [["任务", metrics], ["语言包", report.facts], ["变更明细", report.breakdown]]) {
        if (!list?.length) continue;
        const totals = element("div", null, "brief-metrics");
        totals.append(element("span", title, "brief-key"));
        for (const [name, count, warn] of list) {
          const cell = element("span", name + " ");
          cell.append(element("b", count, warn && count ? "brief-warn" : ""));
          totals.append(cell);
        }
        node.append(totals);
      }
      if (details?.length && report.hint) node.append(element("div", report.hint, "brief-hint"));
      const output = element("div", null, "brief-result");
      output.hidden = true;
      node.append(output);
      if (details?.length) {
        const list = element("details");
        list.append(element("summary", "按站点查看语言包（" + details.length + " 项）"));
        const rows = element("ul");
        for (const detail of details) rows.append(element("li", detail));
        list.append(rows);
        node.append(list);
      }
      host.replaceChildren(node);
      run.onclick = async () => {
        if (run.disabled) return;
        run.disabled = true;
        run.textContent = "正在总结…";
        status.textContent = "正在梳理结论和待办，可继续查看明细";
        try {
          const { summary, cached } = await request(body);
          status.textContent = scope + (cached ? "已复用近期总结" : "Gemini 已总结") + " · 请以原始记录为准";
          const text = format(summary);
          const numbers = [...node.querySelectorAll(".brief-metrics")].map(row =>
            [...row.children].map(cell => cell.textContent).join(" · ")).join("\n");
          output.append(element("strong", summary.headline));
          for (const [title, lines] of [["关键情况", summary.findings], ["建议下一步", summary.actions]]) {
            if (!lines.length) continue;
            const list = element("ul");
            for (const line of lines) list.append(element("li", line));
            output.append(element("h4", title), list);
          }
          output.hidden = false;
          run.textContent = "收起总结";
          run.setAttribute("aria-expanded", "true");
          run.onclick = () => {
            output.hidden = !output.hidden;
            run.textContent = output.hidden ? "查看总结" : "收起总结";
            run.setAttribute("aria-expanded", String(!output.hidden));
          };
          const copy = element("button", "复制结论", "brief-copy");
          copy.type = "button";
          copy.onclick = async () => {
            try {
              await navigator.clipboard.writeText([label, numbers, text].filter(Boolean).join("\n"));
              copy.textContent = "已复制";
            } catch {
              const selection = window.getSelection();
              selection.selectAllChildren(output);
              copy.textContent = "已选中，请手动复制";
            }
          };
          output.after(copy);
          run.addEventListener("click", () => { copy.hidden = output.hidden; });
        } catch (error) {
          status.textContent = error.name === "TimeoutError" ? "生成超时，请稍后重试。" :
            error instanceof TypeError ? "工作台连接失败，请检查本地服务。" : error.message;
          run.textContent = "重试总结";
        } finally {
          run.disabled = false;
        }
      };
    }
    return mount;
  }

  window.operationBrief = { request, format, compact, controller };
})();
