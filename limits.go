package main

import "net/http"

// A 50 MiB upload expands into JSON, decoded images and a multipart buffer.
// Share a slot with scheduled sends and media reopening, rather than queueing bodies.
var publicationSlots = make(chan struct{}, 1)

func acquirePublicationSlot() bool {
	select {
	case publicationSlots <- struct{}{}:
		return true
	default:
		return false
	}
}

func releasePublicationSlot() { <-publicationSlots }

func tryPublicationSlot(w http.ResponseWriter) bool {
	if acquirePublicationSlot() {
		return true
	}
	w.Header().Set("Retry-After", "5")
	writeJSON(w, http.StatusTooManyRequests, params{"reason": "Другая публикация обрабатывается. Попробуйте позже."})
	return false
}
