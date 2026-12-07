package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type chatMessage struct {
	Role       string        `json:"role"`
	Content    string        `json:"content"`
	ToolCalls  []llmToolCall `json:"tool_calls,omitempty"`
	ToolCallID string        `json:"tool_call_id,omitempty"`
	Name       string        `json:"name,omitempty"`
}

type llmToolCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

type llmTool struct {
	Type     string `json:"type"`
	Function struct {
		Name        string          `json:"name"`
		Description string          `json:"description"`
		Parameters  json.RawMessage `json:"parameters"`
	} `json:"function"`
}

type chatRequest struct {
	Model      string        `json:"model"`
	Messages   []chatMessage `json:"messages"`
	Tools      []llmTool     `json:"tools,omitempty"`
	ToolChoice string        `json:"tool_choice,omitempty"`
}

type chatResponse struct {
	Choices []struct {
		Message      chatMessage `json:"message"`
		FinishReason string      `json:"finish_reason"`
	} `json:"choices"`
	Usage *struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
		TotalTokens      int `json:"total_tokens"`
	} `json:"usage"`
	Error *struct {
		Message string `json:"message"`
		Type    string `json:"type"`
	} `json:"error"`
}

var llmHTTP = &http.Client{Timeout: 180 * time.Second}

var llmModelsHTTP = &http.Client{
	Timeout: 3 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

const openAIGPT41ContextWindow = 1047576

func newLLMTool(name, description, parameters string) llmTool {
	t := llmTool{Type: "function"}
	t.Function.Name = name
	t.Function.Description = description
	t.Function.Parameters = json.RawMessage(parameters)
	return t
}

func chatCompletion(ctx context.Context, cfg AISettings, messages []chatMessage, tools []llmTool) (*chatMessage, *ChatUsage, error) {
	if cfg.APIKey == "" && strings.Contains(cfg.BaseURL, "api.openai.com") {
		return nil, nil, fmt.Errorf("API key is required for api.openai.com")
	}
	base := strings.TrimRight(cfg.BaseURL, "/")
	reqBody := chatRequest{
		Model:      cfg.Model,
		Messages:   messages,
		Tools:      tools,
		ToolChoice: "auto",
	}
	raw, err := json.Marshal(reqBody)
	if err != nil {
		return nil, nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if cfg.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	}
	resp, err := llmHTTP.Do(req)
	if err != nil {
		return nil, nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8*1024*1024))
	if err != nil {
		return nil, nil, err
	}
	var parsed chatResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, nil, fmt.Errorf("invalid response from LLM endpoint: %s", truncateMiddle(string(body), 500))
	}
	if resp.StatusCode != http.StatusOK {
		msg := fmt.Sprintf("LLM request failed: HTTP %d", resp.StatusCode)
		if parsed.Error != nil && parsed.Error.Message != "" {
			msg += ": " + parsed.Error.Message
		}
		return nil, nil, fmt.Errorf("%s", msg)
	}
	if parsed.Error != nil {
		return nil, nil, fmt.Errorf("LLM error: %s", parsed.Error.Message)
	}
	if len(parsed.Choices) == 0 {
		return nil, nil, fmt.Errorf("LLM returned no choices")
	}
	var usage *ChatUsage
	if parsed.Usage != nil {
		usage = &ChatUsage{
			PromptTokens:     parsed.Usage.PromptTokens,
			CompletionTokens: parsed.Usage.CompletionTokens,
			TotalTokens:      parsed.Usage.TotalTokens,
			LastPromptTokens: parsed.Usage.PromptTokens,
		}
	}
	return &parsed.Choices[0].Message, usage, nil
}

func modelContextWindow(ctx context.Context, cfg AISettings) int {
	if n := documentedContextWindow(cfg.BaseURL, cfg.Model); n > 0 {
		return n
	}
	return providerContextWindow(ctx, cfg)
}

func providerContextWindow(ctx context.Context, cfg AISettings) int {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(cfg.BaseURL, "/")+"/models", nil)
	if err != nil {
		return 0
	}
	if cfg.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	}
	resp, err := llmModelsHTTP.Do(req)
	if err != nil {
		return 0
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1024*1024))
	if err != nil {
		return 0
	}
	var parsed struct {
		Data []struct {
			ID            string `json:"id"`
			ContextLength int    `json:"context_length"`
			ContextWindow int    `json:"context_window"`
			MaxModelLen   int    `json:"max_model_len"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return 0
	}
	for _, m := range parsed.Data {
		if m.ID != cfg.Model {
			continue
		}
		for _, n := range []int{m.ContextLength, m.ContextWindow, m.MaxModelLen} {
			if n > 0 {
				return n
			}
		}
	}
	return 0
}

func documentedContextWindow(baseURL, model string) int {
	u, err := url.Parse(baseURL)
	if err != nil || u.Hostname() != "api.openai.com" {
		return 0
	}
	switch model {
	case "gpt-4.1", "gpt-4.1-2025-04-14":
		return openAIGPT41ContextWindow
	}
	return 0
}
