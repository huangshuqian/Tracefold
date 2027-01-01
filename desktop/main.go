package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed assets/index.html
var bundle embed.FS

func main() {
	if len(os.Args) > 1 && os.Args[1] == "mcp" {
		key := "shared"
		if len(os.Args) > 2 {
			key = os.Args[2]
		}
		serveMCP(os.Stdin, os.Stdout, key)
		return
	}
	assets, err := fs.Sub(bundle, "assets")
	if err != nil {
		log.Fatal(err)
	}
	app := newDesktop()
	err = wails.Run(&options.App{
		Title: "Tracefold", Width: 1280, Height: 860, MinWidth: 860, MinHeight: 620,
		BackgroundColour: options.NewRGB(246, 247, 251),
		AssetServer:      &assetserver.Options{Assets: assets},
		OnStartup:        func(ctx context.Context) { app.ctx = ctx },
		OnShutdown:       func(context.Context) { app.CancelDiagnosis() },
		Bind:             []interface{}{app},
		Windows:          &windows.Options{Theme: windows.Light},
		Mac: &mac.Options{DisableEscapeExitsFullscreen: true, About: &mac.AboutInfo{
			Title: "Tracefold", Message: "Local AI token usage · MIT License",
		}},
	})
	if err != nil {
		log.Fatal(err)
	}
}
