// Render Tracefold's stacked mark at native icon sizes for both platforms.
package main

import (
	"image"
	"image/color"
	"image/png"
	"log"
	"os"

	"github.com/tc-hib/winres"
	"github.com/tc-hib/winres/version"
	"golang.org/x/image/vector"
)

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	img := image.NewRGBA(image.Rect(0, 0, 1024, 1024))
	shape := func(rgb uint32, points ...float32) {
		r := vector.NewRasterizer(1024, 1024)
		r.MoveTo(26*points[0]+44, 26*points[1]+44)
		for i := 2; i < len(points); i += 2 {
			r.LineTo(26*points[i]+44, 26*points[i+1]+44)
		}
		r.ClosePath()
		c := color.RGBA{uint8(rgb >> 16), uint8(rgb >> 8), uint8(rgb), 255}
		r.Draw(img, img.Bounds(), image.NewUniform(c), image.Point{})
	}
	shape(0x36c6b5, 1, 25, 18, 34, 35, 25, 35, 30, 18, 36, 1, 30)
	shape(0x4238bd, 1, 16, 18, 25, 35, 16, 35, 23, 18, 32, 1, 23)
	shape(0x948aff, 1, 10, 18, 18, 18, 25, 1, 16)
	shape(0x5546e5, 18, 18, 35, 10, 35, 16, 18, 25)
	shape(0x6759ee, 1, 10, 18, 1, 35, 10, 18, 19)
	f, err := os.Create("assets/mark.png")
	check(err)
	check(png.Encode(f, img))
	check(f.Close())
	icon, err := winres.NewIconFromResizedImage(img, nil)
	check(err)
	var rs winres.ResourceSet
	check(rs.SetIcon(winres.ID(1), icon))
	vi := version.Info{FileVersion: [4]uint16{0, 2, 0, 2}, ProductVersion: [4]uint16{0, 2, 0, 2}}
	check(vi.Set(version.LangDefault, version.ProductName, "Tracefold"))
	check(vi.Set(version.LangDefault, version.FileDescription, "Tracefold Desktop"))
	check(vi.Set(version.LangDefault, version.ProductVersion, "0.2.0-preview.2"))
	check(vi.Set(version.LangDefault, version.FileVersion, "0.2.0.2"))
	check(vi.Set(version.LangDefault, version.OriginalFilename, "Tracefold.exe"))
	rs.SetVersionInfo(vi)
	rs.SetManifest(winres.AppManifest{DPIAwareness: winres.DPIPerMonitorV2, LongPathAware: true, UseCommonControlsV6: true})
	out, err := os.Create("tracefold_windows_amd64.syso")
	check(err)
	check(rs.WriteObject(out, winres.ArchAMD64))
	check(out.Close())
}
