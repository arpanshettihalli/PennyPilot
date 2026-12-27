from __future__ import annotations

import json
import logging
from typing import Any
from urllib import error as urllib_error
from urllib import request as urllib_request

logger = logging.getLogger(__name__)


class OllamaError(Exception):
    """Base exception for Ollama client errors."""


class OllamaUnavailableError(OllamaError):
    """Raised when the Ollama service cannot be reached."""


class OllamaModelNotFoundError(OllamaError):
    """Raised when the configured model is not available in Ollama."""


class OllamaClient:
    """Server-side HTTP client for Ollama's /api/chat and /api/tags endpoints.

    This endpoint MUST remain private to the backend and never be exposed directly
    to public browser clients.
    """

    def __init__(self, base_url: str, model: str, timeout_seconds: float = 120.0):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.cpu_only = False
        self.timeout_seconds = float(timeout_seconds)

    def _request_json(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
        timeout: float | None = None,
    ) -> dict[str, Any]:
        url = f"{self.base_url}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json"} if data is not None else {}
        req = urllib_request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib_request.urlopen(req, timeout=timeout or self.timeout_seconds) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib_error.HTTPError as exc:
            body = ""
            try:
                body = exc.read().decode("utf-8", errors="replace")
            except Exception:
                pass
            if exc.code == 404:
                raise OllamaModelNotFoundError(
                    f"Ollama model '{self.model}' was not found ({body or 'HTTP 404'})."
                ) from exc
            raise OllamaError(f"Ollama returned HTTP {exc.code}: {body or exc.reason}") from exc
        except (urllib_error.URLError, TimeoutError, OSError) as exc:
            raise OllamaUnavailableError(
                f"Cannot reach Ollama service at configured private endpoint: {exc}"
            ) from exc
        except json.JSONDecodeError as exc:
            raise OllamaError(f"Ollama returned invalid JSON: {exc}") from exc

    def check_health(self, timeout: float = 3.0) -> dict[str, Any]:
        """Check whether Ollama is reachable and whether the configured model is pulled."""
        try:
            tags = self._request_json("GET", "/api/tags", timeout=timeout)
            models = [str(m.get("name") or "") for m in (tags.get("models") or [])]
            target = self.model.lower()
            model_present = any(
                name.lower() == target or name.lower().startswith(f"{target}:")
                for name in models
            )
            return {
                "status": "available" if model_present else "degraded",
                "available": model_present,
                "reachable": True,
                "model": self.model,
                "installed_models": models,
                "detail": (
                    None
                    if model_present
                    else f"Ollama is reachable, but model '{self.model}' is not pulled yet."
                ),
            }
        except OllamaUnavailableError as exc:
            return {
                "status": "unavailable",
                "available": False,
                "reachable": False,
                "model": self.model,
                "detail": str(exc),
            }
        except OllamaError as exc:
            return {
                "status": "unavailable",
                "available": False,
                "reachable": False,
                "model": self.model,
                "detail": str(exc),
            }

    def chat(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        temperature: float = 0.2,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "think": False,
            "options": {"temperature": temperature, "num_ctx": 8192},
        }
        if tools:
            payload["tools"] = tools
        if self.cpu_only:
            payload["options"]["num_gpu"] = 0
        try:
            return self._request_json("POST", "/api/chat", payload=payload, timeout=self.timeout_seconds)
        except OllamaError as exc:
            if self.cpu_only or "cuda error" not in str(exc).lower():
                raise
            # Only retry inference. No tool has been dispatched for this model call yet.
            logger.warning("Ollama CUDA initialization failed. Retrying locally on CPU.")
            payload["options"]["num_gpu"] = 0
            response = self._request_json("POST", "/api/chat", payload=payload, timeout=self.timeout_seconds)
            self.cpu_only = True
            return response
