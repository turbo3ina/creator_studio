package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

type entity struct {
	Type     string `json:"type"`
	Offset   int    `json:"offset"`
	Length   int    `json:"length"`
	URL      string `json:"url,omitempty"`
	Language string `json:"language,omitempty"`
}
type copyTextButton struct {
	Text string `json:"text"`
}
type linkButton struct {
	Text     string          `json:"text"`
	URL      string          `json:"url,omitempty"`
	CopyText *copyTextButton `json:"copy_text,omitempty"`
	Style    string          `json:"style,omitempty"`
}
type photo struct {
	Base64  []byte
	Spoiler bool
}
type publication struct {
	ChatID     int64
	Text       string
	Entities   []entity
	Button     *linkButton
	Buttons    []linkButton
	ButtonRows [][]linkButton
	Images     []photo
	Options    struct {
		Silent      bool `json:"disable_notification"`
		Protect     bool `json:"protect_content"`
		HidePreview bool `json:"disable_web_page_preview"`
	}
	RequestKey string
	Due        int64
}

func (p *publication) effectiveButtonRows() [][]linkButton {
	if len(p.ButtonRows) > 0 {
		rows := make([][]linkButton, 0, len(p.ButtonRows))
		for _, row := range p.ButtonRows {
			if len(row) > 0 {
				rows = append(rows, row)
			}
		}
		if len(rows) > 0 {
			return rows
		}
	}
	if len(p.Buttons) > 0 {
		rows := make([][]linkButton, len(p.Buttons))
		for i, b := range p.Buttons {
			rows[i] = []linkButton{b}
		}
		return rows
	}
	if p.Button != nil {
		return [][]linkButton{{*p.Button}}
	}
	return nil
}

func flattenButtonRows(rows [][]linkButton) []linkButton {
	if len(rows) == 0 {
		return nil
	}
	var flat []linkButton
	for _, row := range rows {
		flat = append(flat, row...)
	}
	return flat
}

func firstButton(btns []linkButton) *linkButton {
	if len(btns) == 0 {
		return nil
	}
	b := btns[0]
	return &b
}

var requestKeyPattern = regexp.MustCompile("^[0-9a-f]{32}$")

func validLink(s string) bool {
	u, e := url.Parse(s)
	return e == nil && u.Hostname() != "" && (u.Scheme == "https" || u.Scheme == "http") && u.User == nil
}

func (p *publication) validate() string {
	if !requestKeyPattern.MatchString(p.RequestKey) || p.ChatID == 0 {
		return "Проверьте получателя."
	}
	return p.validateContent()
}
func (p *publication) validateContent() string {
	n := utf16Len(p.Text)
	if n > 4096 || len(p.Images) > 10 || (len(p.Images) == 0 && strings.TrimSpace(p.Text) == "") {
		return "Проверьте текст, вложения и получателя."
	}
	if p.Due != 0 && p.Due <= time.Now().UnixMilli() {
		return "Выберите время в будущем."
	}
	if rows := p.effectiveButtonRows(); len(rows) > 0 {
		if len(p.Images) > 1 {
			return "Проверьте кнопки и вложения."
		}
		for _, row := range rows {
			for _, b := range row {
				if strings.TrimSpace(b.Text) == "" || utf16Len(b.Text) > 64 {
					return "Проверьте текст кнопки."
				}
				hasURL := b.URL != ""
				hasCopy := b.CopyText != nil
				if hasURL == hasCopy {
					return "Проверьте кнопку и действие."
				}
				if hasURL && !validLink(b.URL) {
					return "Проверьте кнопку и ссылку."
				}
				if hasCopy && (strings.TrimSpace(b.CopyText.Text) == "" || utf16Len(b.CopyText.Text) > 256) {
					return "Проверьте текст для копирования (от 1 до 256 символов)."
				}
				switch b.Style {
				case "", "success", "danger", "primary":
				default:
					return "Некорректный цвет кнопки."
				}
			}
		}
	}
	for _, e := range p.Entities {
		if e.Offset < 0 || e.Length < 1 || e.Offset > n || e.Length > n-e.Offset {
			return "Проверьте границы форматирования."
		}
		switch e.Type {
		case "bold", "italic", "underline", "strikethrough", "spoiler", "code", "pre", "blockquote", "expandable_blockquote":
		case "text_link":
			if !validLink(e.URL) {
				return "Некорректная ссылка."
			}
		default:
			return "Неизвестный формат текста."
		}
	}
	total := 0
	for _, im := range p.Images {
		total += len(im.Base64)
		switch http.DetectContentType(im.Base64) {
		case "image/jpeg", "image/png", "image/webp", "image/gif":
		default:
			return "Используйте JPEG, PNG, GIF или WebP."
		}
	}
	if total > 50<<20 {
		return "Общий размер фото превышает 50 МиБ."
	}
	return ""
}

func (a *api) post(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Launch       string
		ChannelTitle string
		publication
	}
	ctx := r.Context()
	var user *launchInfo
	var launch string
	var ok bool
	// The current client authenticates before loading the large media payload.
	// Old clients may still submit body-authenticated text-only/small posts.
	limit := int64(maxBodyBytes)
	if header := r.Header.Get("X-Studio-Launch"); header != "" {
		if len(header) > 3*maxBodyBytes {
			writeJSON(w, http.StatusUnauthorized, params{})
			return
		}
		var err error
		launch, err = url.PathUnescape(header)
		if err != nil || launch == "" || len(launch) > maxBodyBytes {
			writeJSON(w, http.StatusUnauthorized, params{})
			return
		}
		user, ok = a.verifyLaunch(ctx, w, launch)
		if !ok {
			return
		}
		if !tryPublicationSlot(w) {
			return
		}
		defer releasePublicationSlot()
		limit = 68 << 20
	}
	oversized := func() {
		reason := "Общий размер фото превышает 50 МиБ."
		if user == nil {
			reason = "Откройте Студию заново, чтобы отправить большой пост."
		}
		writeJSON(w, http.StatusRequestEntityTooLarge, params{"reason": reason})
	}
	if r.ContentLength > limit {
		oversized()
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			oversized()
		} else {
			writeJSON(w, http.StatusBadRequest, params{"reason": "Проверьте данные поста и размер фото (до 50 МиБ)."})
		}
		return
	}
	if user == nil {
		if in.Launch == "" {
			writeJSON(w, http.StatusUnauthorized, params{})
			return
		}
		user, ok = a.verifyLaunch(ctx, w, in.Launch)
		if !ok {
			return
		}
		if !tryPublicationSlot(w) {
			return
		}
		defer releasePublicationSlot()
	} else if in.Launch != "" && in.Launch != launch {
		writeJSON(w, http.StatusUnauthorized, params{})
		return
	}
	if reason := in.validate(); reason != "" {
		writeJSON(w, 422, params{"reason": reason})
		return
	}
	uid := user.User.ID
	ch := a.store.activeChannel(in.ChatID)
	if !ch && !a.store.activeGroup(in.ChatID) {
		writeJSON(w, 403, params{"reason": "Чат недоступен"})
		return
	}
	if err := a.checkPost(ctx, uid, in.ChatID, ch); err != nil {
		writeJSON(w, 403, params{"reason": err.Error()})
		return
	}
	if in.Due > 0 {
		if a.queue == nil || a.queue.add(ctx, uid, ch, in.publication) != nil {
			writeJSON(w, 503, params{"reason": "Не удалось поставить в очередь. Проверьте раздел «Отложенные»."})
			return
		}
		writeJSON(w, 200, params{"scheduled": true})
		return
	}
	var id int64
	var err error
	if a.queue != nil {
		id, err = a.queue.beginImmediate(ctx, uid, ch, in.publication)
		if err != nil {
			writeJSON(w, http.StatusConflict, params{"reason": "Не удалось подтвердить предыдущую отправку. Проверьте чат перед повторной публикацией."})
			return
		}
	}
	if id == 0 {
		id, err = a.bot.deliver(ctx, &in.publication)
		if a.queue != nil {
			finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
			finishErr := a.queue.finishImmediate(finishCtx, in.RequestKey, id, err)
			cancel()
			if finishErr != nil {
				slog.Warn("Не удалось сохранить результат немедленной публикации")
				// A confirmed WB receipt is success, even if storing it failed.
				// The durable claim still forbids retrying the same key.
				if id == 0 || err != nil {
					writeJSON(w, http.StatusServiceUnavailable, params{"reason": "Не удалось сохранить результат отправки. Проверьте чат перед повторной публикацией."})
					return
				}
			}
		}
		if err != nil {
			outcome := deliveryOutcome(job{}, id, err, "history")
			writeJSON(w, http.StatusBadGateway, params{"reason": outcome.Reason})
			return
		}
	}
	a.recordHistory(ctx, uid, user.User.FirstName, in.publication, id, in.ChannelTitle)
	writeJSON(w, http.StatusOK, params{"messageId": id})
}

func (a *api) checkPost(ctx context.Context, uid, id int64, ch bool) error {
	ok, err := a.bot.mayPublish(ctx, id, uid, ch)
	if err != nil {
		return errors.New("Не удалось проверить доступ в WB Chat")
	}
	if !ok {
		return errors.New("Нет права на публикацию в этом чате")
	}
	return nil
}

type receipt struct {
	ID int64 `json:"message_id"`
}

func (b *botClient) deliver(ctx context.Context, p *publication) (int64, error) {
	fields := params{"chat_id": p.ChatID, "request_key": p.RequestKey, "disable_notification": p.Options.Silent, "protect_content": p.Options.Protect}
	if rows := p.effectiveButtonRows(); len(rows) > 0 {
		fields["reply_markup"] = params{"inline_keyboard": rows}
	}
	var result receipt
	var err error
	if len(p.Images) == 0 {
		fields["text"] = p.Text
		fields["disable_web_page_preview"] = p.Options.HidePreview
		if len(p.Entities) > 0 {
			fields["entities"] = p.Entities
		}
		err = b.call(ctx, "sendMessage", fields, &result)
	} else {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		album := len(p.Images) > 1
		method := "sendPhoto"
		var media []params
		for i, image := range p.Images {
			key := "photo"
			entry := fields
			if album {
				method = "sendMediaGroup"
				key = fmt.Sprintf("image%d", i)
				entry = params{"type": "photo", "media": "attach://" + key}
				media = append(media, entry)
			}
			entry["has_spoiler"] = image.Spoiler
			if i == 0 && p.Text != "" {
				entry["caption"] = p.Text
				if len(p.Entities) > 0 {
					entry["caption_entities"] = p.Entities
				}
			}
			ext := strings.TrimPrefix(http.DetectContentType(image.Base64), "image/")
			part, e := writer.CreateFormFile(key, key+"."+ext)
			if e != nil {
				return 0, e
			}
			if _, e = part.Write(image.Base64); e != nil {
				return 0, e
			}
		}
		if album {
			fields["media"] = media
		}
		for k, v := range fields {
			s, ok := v.(string)
			if !ok {
				data, e := json.Marshal(v)
				if e != nil {
					return 0, e
				}
				s = string(data)
			}
			if e := writer.WriteField(k, s); e != nil {
				return 0, e
			}
		}
		if e := writer.Close(); e != nil {
			return 0, e
		}
		req, e := http.NewRequestWithContext(ctx, "POST", b.endpoint+method, &body)
		if e != nil {
			return 0, errors.New("Ошибка адреса WB Chat")
		}
		req.Header.Set("Content-Type", writer.FormDataContentType())
		if album {
			var group []receipt
			err = b.execute(req, &group)
			if len(group) > 0 {
				result = group[0]
			}
		} else {
			err = b.execute(req, &result)
		}
	}
	if err != nil {
		return 0, err
	}
	if result.ID == 0 {
		return 0, errors.New("WB Chat не вернул номер сообщения. Проверьте чат.")
	}
	return result.ID, nil
}
