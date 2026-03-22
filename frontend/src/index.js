import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import App from "@/App";

function shouldIgnoreExtensionRuntimeIssue(message, filename, stack) {
  const msg = String(message || "");
  const file = String(filename || "");
  const trace = String(stack || "");
  if (!msg.includes("Response body is already used")) return false;
  if (file.startsWith("chrome-extension://")) return true;
  return trace.includes("chrome-extension://");
}

window.addEventListener(
  "error",
  (event) => {
    const message = event?.error?.message || event?.message;
    const stack = event?.error?.stack || "";
    if (!shouldIgnoreExtensionRuntimeIssue(message, event?.filename, stack)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  },
  true
);

window.addEventListener("unhandledrejection", (event) => {
  const reason = event?.reason;
  const message = reason?.message || reason;
  const stack = reason?.stack || "";
  if (!shouldIgnoreExtensionRuntimeIssue(message, "", stack)) return;
  event.preventDefault();
});

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
