#!/usr/bin/env python3
"""Apply the DLZ Creator Modded patches to Mackie's /srv/app.js, /srv/server.js or the audio graphs.

Usage: patch.py app <app.js>
       patch.py server <server.js>
       patch.py graph <mixergraph-dlzlite.js>   (/usr/local/share/evolve-a1/, dspserver's graph, XS)
       patch.py graph-full <mixergraph.js>      (the same folder, the full-size's graph)
       patch.py --check app|server|graph|graph-full <file>   (only check the anchors and the mod file, write
                                                   nothing; the installer runs this on the read-only
                                                   eMMC before its accept screen)

The first run keeps the original as <file>.orig; every run patches from that original, so it can
be re-run after changing the patches. The patches are applied in order, each to the text the ones
before it left, so an anchor may chain onto an earlier patch's replacement (it is then counted in
that text, not in the original). Each anchor must occur exactly once there (or the number of times
the patch names), otherwise nothing is written (a different firmware build needs its anchors checked)
and the exit code is 65 (ANCHOR_MISS; any other failure exits 1). Our own code
is appended afterwards: the app mod (the parts app-mod/parts.txt lists, with the mod version and its
CHANGELOG.md section stamped in), the server mod (server-mod/parts.txt) or graph-mod/dlzmod-graph.js,
the latter on both models' graphs. A mod's parts are joined in their listed order into one text.

The patched server.js only ever runs from the SD card, where the only SD slot holds the boot card
(FORMAT SD would wipe its bootloader and partition table) and Mackie updates must not be installed
(they can bring new GD32 firmware and overwrite the mod; see notes/modding-guide.md, Brick risks).
Recordings get free, unique names (server-mod/dlzmod-server.js).
"""
import json
import os
import re
import sys
from pathlib import Path

from modversion import read_version

HERE = Path(__file__).parent


def write_atomic(path, data):
    """Write next to the target, flush to disk, then rename over it: a power cut leaves the old file
    or the new one, never an empty one (the drop-in update runs this on the running card)."""
    tmp = path.with_name(path.name + ".dlzmod-new")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
VERSION_PLACEHOLDER = "%%DLZMOD_VERSION%%"
# with its quotes: replaced by a JS string literal
NOTES_PLACEHOLDER = '"%%DLZMOD_NOTES%%"'
# next to VERSION: the repo's, or the package's own copy (release/mkpackage.sh)
CHANGELOG_FILE = HERE.parent / "CHANGELOG.md"
# the release notes' groups (release/release-notes.sh), in their order
NOTES_GROUPS = (("DLZ FEATURE", "DLZ features"), ("DLZ BUG", "DLZ bugs fixed"),
                ("MOD FEATURE", "Mod features"), ("MOD BUG", "Mod bugs fixed"))
NOTES_MAX = 8000
# the exit code for an anchor that is not there as often as its patch says (sysexits' EX_DATAERR): the
# drop-in updater reports this one as "does not fit this firmware", any other failure as a failed check
ANCHOR_MISS = 65


def version_notes(version, path=CHANGELOG_FILE):
    """What changed in this version, for the popup after an update: the version's `## vX.Y.Z`
    section of CHANGELOG.md grouped as the release notes, without the title prefixes and issue
    numbers. Empty without the file or the section; a file it cannot read never stops the patch."""
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return ""
    except (OSError, ValueError) as e:
        print(f"note: {path.name} not read ({e}): no notes for What's New", file=sys.stderr)
        return ""
    groups = {head: [] for _, head in NOTES_GROUPS}
    other = []
    on = False
    for line in text.replace("\r\n", "\n").split("\n"):
        if line.startswith("## "):
            on = line[3:].strip() == version
            continue
        if not on or not line.startswith("- "):
            continue
        item = line[2:].strip()
        for pre, head in NOTES_GROUPS:
            if item.startswith(f"({pre}) "):
                groups[head].append(item[len(pre) + 3:])
                break
        else:
            other.append(item)
    parts = [head + "\n" + "\n".join("• " + i for i in items) for head, items in groups.items() if items]
    if other:
        parts.append("\n".join("• " + i for i in other))
    notes = "\n\n".join(parts)
    if not notes:
        print(f"note: {path.name} has no items for {version}: no notes for What's New", file=sys.stderr)
    elif len(notes) > NOTES_MAX:   # whole lines only
        notes = notes[:notes.rfind("\n", 0, NOTES_MAX)].rstrip()
    return notes

# the pads' colours past Mackie's 10: (swatch on the screen, pad lit, pad at rest), added to the
# end of Mackie's lists (a pad saves its index, B.x.n.color 0-9 in stock, so only ever add to the end).
# At rest about half the lit colour, as Mackie's own pairs. Stock or an older mod finds no entry for
# 10 and up: the screen draws the pad grey, the server sends no colour (notes/mod.md, "Pad Colours")
PAD_COLORS = [
    ("#f9f9f9", "#ffffff", "#7f7f7f"),   # white (the screen: Mackie's own white)
    ("#2e70b7", "#2e70b7", "#17385b"),   # deep blue
    ("#854d9e", "#854d9e", "#42264f"),   # deep purple
]
# Mackie's lists: the swatches and the lit pads (one list), the pads at rest
PAD_COLOR_LISTS = (
    'sample:["#ea1a5b","#ee3524","#f0582a","#f9a42b","#ffc909","#9ccc56","#85cca9","#21baac","#1ba9d5","#a276b3"]',
    '["#ea1a5b","#ee3524","#f0582a","#f9a42b","#ffc909","#9ccc56","#85cca9","#21baac","#1ba9d5","#a276b3"]',
    '["#750d2e","#771a12","#782c15","#7c5215","#7F6404","#4e662b","#426654","#105d56","#0d546a","#513b59"]',
)

# (what, anchor in Mackie's code, replacement)
APP_PATCHES = [
    (
        # startGUI builds the pages once the hub's INIT is in (dlzmod.theme with it); widgets copy
        # their colours when they are made
        "theme: palette set before the pages are built",
        # and no EQ page open yet (the hub may still have the one of a screen before a restart)
        "function startGUI(t){",
        # and the browser's layout fitted to the window ($ENV.isNode is known by now)
        "function startGUI(t){DLZMOD_applyTheme();DLZMOD_rtaShown(null,!1);DLZMOD_fitInit();",
    ),
    (
        # a full redraw paints the page, then the widgets; DLZMOD_bgNeeded leaves out a widget's
        # background when its page has just painted that same colour under it
        "full redraw: starts",
        "_drawAll(t){this.clear(t),this.havePaint&&this.paint();",
        "_drawAll(t){DLZMOD_fullRedraw=!0;this.clear(t),this.havePaint&&this.paint();",
    ),
    (
        "full redraw: ends",
        "this.mWidgets[t].internalUpdate(this.fctx)}drawAllFg(){",
        "this.mWidgets[t].internalUpdate(this.fctx);DLZMOD_fullRedraw=!1}drawAllFg(){",
    ),
    (
        # a widget that throws in a full redraw would leave the flag up, and every later redraw of a
        # single widget without its background
        "full redraw: over by the next tick",
        "updater(){let t=Util.getTime(),e=(t-this.lastUpdateTime)",
        "updater(){DLZMOD_fullRedraw=!1;let t=Util.getTime(),e=(t-this.lastUpdateTime)",
    ),
    (
        # the screen's clear costs a full layer of paint in glesgui, and a full redraw paints every pixel
        "full redraw: no clear of the screen",
        "clear(t){this.alternativeClear?this.canvas.width=this.canvas.width:this.ctx.clearRect(0,0,this.w,this.h),!t&&this.clearFg()",
        "clear(t){this.alternativeClear?this.canvas.width=this.canvas.width:DLZMOD_fullRedraw||this.ctx.clearRect(0,0,this.w,this.h),!t&&this.clearFg()",
    ),
    (
        # the top sheet's clear is a job of its own on the GPU, a full layer, on every page; it
        # goes when the sheet is known to be empty (DLZMOD_fgClear)
        "top sheet: clear only when it may hold something",
        "this.fcanvas.width=this.fcanvas.width:this.fctx.clearRect(0,0,this.w,this.h),this.overlayBgColor&&",
        "this.fcanvas.width=this.fcanvas.width:DLZMOD_fgClear(this),this.overlayBgColor&&",
    ),
    (
        # at the top: Mackie's helpers (drawText, fRect ...) take another path further down
        "top sheet: a drawing call marks it",
        '"function"==typeof e[s]?i[s]=(...a)=>{let o,n=!1;',
        '"function"==typeof e[s]?i[s]=(...a)=>{"fctx"===t&&(DLZMOD_fgEmpty=!1);let o,n=!1;',
    ),
    (
        # glesgui marks the sheet as used on any fctx command, a setting too
        "top sheet: a setting marks it",
        "let a={obj:t,call:s,args:[i]};PIPELINE_DEBUG&&console.log(a),",
        'let a={obj:t,call:s,args:[i]};"fctx"===t&&(DLZMOD_fgEmpty=!1);PIPELINE_DEBUG&&console.log(a),',
    ),
    (
        # a new glesgui has a sheet nobody cleared, and what was waiting to be sent is dropped here
        "top sheet: unknown after connecting to glesgui",
        "canvasWebsocket.onopen=()=>{canvasWebsocketOpen=!0,",
        "canvasWebsocket.onopen=()=>{DLZMOD_fgEmpty=!1,canvasWebsocketOpen=!0,",
    ),
    (
        # asleep, a touch on the dark screen does nothing but wake the mixer (DLZMOD_sleepTouch);
        # awake, the server hears of touches for the idle timer
        "sleep: touches dropped while asleep",
        "canvasWebsocket.onmessage=t=>{let e=t.data;if(!e)return;",
        "canvasWebsocket.onmessage=t=>{let e=t.data;if(!e)return;if(DLZMOD_sleepTouch(e))return;",
    ),
    (
        # a seventh Control mode in the pad editor, Sleep (ctrl.mode "sleep"; the server's
        # DLZMOD_sleepCmd acts on it, stock's PADPRSD ignores a mode it does not know). Seven buttons
        # narrower than stock's six, so they fit the page (DLZMOD_padModeX)
        "sleep: the pad editor's Sleep mode, the buttons",
        "let e=[lang.CENSOR,lang.MUTE_GROUP,lang.LOCALS_ONLY,lang.INTERCOM,lang.FADE,lang.DUCKING],"
        "i=[E_PAD_CONTROL_MODE.CENSOR,E_PAD_CONTROL_MODE.MUTE,E_PAD_CONTROL_MODE.LOCALS,"
        "E_PAD_CONTROL_MODE.INTERCOM,E_PAD_CONTROL_MODE.FADE,E_PAD_CONTROL_MODE.DUCKING],"
        "s=[ICON_FONT.censor,$FA.volume_mute,ICON_FONT.locals,ICON_FONT.intercom,ICON_FONT.fade,ICON_FONT.ducking];"
        "e.forEach(((e,a)=>{this.modes.push(new E1ToggleButton(this,{anchors:[98*(a-2.5)|0,60,null,null,!0],"
        "round:6,size:[96,100],",
        "let e=[lang.CENSOR,lang.MUTE_GROUP,lang.LOCALS_ONLY,lang.INTERCOM,lang.FADE,lang.DUCKING,DLZMOD_sleepLabel()],"
        "i=[E_PAD_CONTROL_MODE.CENSOR,E_PAD_CONTROL_MODE.MUTE,E_PAD_CONTROL_MODE.LOCALS,"
        "E_PAD_CONTROL_MODE.INTERCOM,E_PAD_CONTROL_MODE.FADE,E_PAD_CONTROL_MODE.DUCKING,\"sleep\"],"
        "s=[ICON_FONT.censor,$FA.volume_mute,ICON_FONT.locals,ICON_FONT.intercom,ICON_FONT.fade,ICON_FONT.ducking,DLZMOD_sleepIcon()];"
        "e.forEach(((e,a)=>{this.modes.push(new E1ToggleButton(this,{anchors:[DLZMOD_padModeX(a),60,null,null,!0],"
        "round:6,size:[DLZMOD_padModeW(),100],",
    ),
    (
        # the names a size smaller in the narrower buttons ("Mute Group" filled stock's at 12pt)
        "sleep: the pad editor's Sleep mode, the names' size",
        'border:2,font:Font.font(600,"12pt"),text:wrapText(e,12,10)',
        'border:2,font:Font.font(600,"11pt"),text:wrapText(e,12,10)',
    ),
    (
        "sleep: the pad editor's Sleep mode, its icon",
        'iconFont:1==a?Font.fa("54px"):0==a?Font.svg("42px"):getIconFont(s[a],"46px"),iconX:46,',
        'iconFont:6==a?Font.fa("40px"):1==a?Font.fa("54px"):0==a?Font.svg("42px"):getIconFont(s[a],"46px"),'
        "iconX:DLZMOD_padModeW()/2|0,",
    ),
    (
        "sleep: a sleep pad's name on the pads page",
        'i=["censor","mute","locals","intercom","fade","ducking"].indexOf(e)||0;'
        "this.type=[lang.CENSOR,lang.MUTE_GROUP,lang.LOCALS_ONLY,lang.INTERCOM,lang.FADE,lang.DUCKING][i]||\"\"",
        'i=["censor","mute","locals","intercom","fade","ducking","sleep"].indexOf(e)||0;'
        "this.type=[lang.CENSOR,lang.MUTE_GROUP,lang.LOCALS_ONLY,lang.INTERCOM,lang.FADE,lang.DUCKING,DLZMOD_sleepLabel()][i]||\"\"",
    ),
    (
        # Toggle / Hold means nothing for Sleep: the pad editor's Pad Behavior row hidden for it
        # (DLZMOD_sleepBehavior), when the editor shows a Control pad and when its mode is picked
        "sleep: no Pad Behavior for a sleep pad, the editor",
        'case E_PAD_MODE.CONTROL:this.bBehavior.forEach((t=>{t.show(),t.setKey(e+"ctrl.hold")})),'
        "this.bAssign.forEach((t=>t.hide()));break;",
        'case E_PAD_MODE.CONTROL:this.bBehavior.forEach((t=>{t.show(),t.setKey(e+"ctrl.hold")})),'
        "this.bAssign.forEach((t=>t.hide())),DLZMOD_sleepBehavior(this);break;",
    ),
    (
        "sleep: no Pad Behavior for a sleep pad, the mode buttons",
        "groupIndex:i[a],triggerOnUp:!1,onToggle:()=>{this.sync(!0),t.update()}",
        "groupIndex:i[a],triggerOnUp:!1,onToggle:()=>{this.sync(!0),DLZMOD_sleepBehavior(t),t.update()}",
    ),
    (
        # the brightness panel's three sliders closer together (stock: from 65, 125 apart), so
        # Sleep After fits under them (DLZMOD_brightRow)
        "sleep: the brightness sliders closer together, the first",
        "let t=65;this.sl0=new E1HSlider(this,{anchors:[h,t,h,null]",
        "let t=DLZMOD_brightRow(0);this.sl0=new E1HSlider(this,{anchors:[h,t,h,null]",
    ),
    (
        "sleep: the brightness sliders closer together, the others",
        "anchors:[h,t+=125,h,null],color:Color.knobs[",
        "anchors:[h,t+=DLZMOD_brightRow(1)-DLZMOD_brightRow(0),h,null],color:Color.knobs[",
        2,
    ),
    (
        # Settings, System, the brightness panel: Button Brightness (DLZMOD_buttonRow), then
        # Sleep After and Sleep Now (DLZMOD_sleepRow) under the sliders, with the mod's mark
        "sleep: Button Brightness, Sleep After and Sleep Now on the brightness panel",
        'label:lang.DIM_BRIGHTNESS,key:"settings.brightness.dim"});',
        'label:lang.DIM_BRIGHTNESS,key:"settings.brightness.dim"}),DLZMOD_buttonRow(this,h),DLZMOD_sleepRow(this,h);',
    ),
    (
        # Settings' knob panel (Mackie's three brightness knobs): the fourth knob, unused there,
        # on Button Brightness (DLZMOD_brightKnobs, through the stand-in: faderlink's table has no
        # dlzmod.button)
        "button brightness: the fourth knob on Settings",
        "SET_KNOBS(t)}setPage(t){switch(this.page=t",
        "SET_KNOBS(DLZMOD_brightKnobs(t))}setPage(t){switch(this.page=t",
    ),
    (
        "sleep: the mod's mark on the brightness panel",
        "this.widgets.forEach((e=>{e.label&&t.drawText(e.label,27,e.y-12)}))}}),this.bt=new Widget",
        "this.widgets.forEach((e=>{e.label&&t.drawText(e.label,27,e.y-12)})),DLZMOD_sleepMark(t,this)}}),this.bt=new Widget",
    ),
    (
        "full redraw: a strip's background",
        "paint(t){t.fRect(this.bgColor,0,0,this.w,this.h),t.strokeStyle=Color.stripBorder,",
        "paint(t){DLZMOD_bgNeeded(this)&&t.fRect(this.bgColor,0,0,this.w,this.h),t.strokeStyle=Color.stripBorder,",
    ),
    (
        "full redraw: a list's background",
        "paint(t){t.fillStyle=this.bgColor,t.fillRoundRect(0,0,this.w,this.h,this.borderRound),this.useGradient&&",
        "paint(t){DLZMOD_bgNeeded(this)&&(t.fillStyle=this.bgColor,t.fillRoundRect(0,0,this.w,this.h,this.borderRound)),this.useGradient&&",
    ),
    (
        "full redraw: the FX panel's background",
        "paint(t){let e=this.w/2|0;this.h,this.w,this.h;if(t.fRect(this.bgColor,0,0,this.w,this.h),this.bg&&t.drawImg(this.bg,0,0)",
        "paint(t){let e=this.w/2|0;this.h,this.w,this.h;if(DLZMOD_bgNeeded(this)&&t.fRect(this.bgColor,0,0,this.w,this.h),this.bg&&t.drawImg(this.bg,0,0)",
    ),
    (
        # a child queued before its page in the same tick is left to the page's redraw (t: its
        # place in the queue, s: the loop's end); after the loop, one the page did not paint after all
        "update queue: a child its page repaints anyway",
        "const e=this.updateQueue[t];e.visible&&e.internalUpdate(e._overlay?this.fctx:this.ctx)}this.updateQueue.length=0}",
        "const e=this.updateQueue[t];e.visible&&!DLZMOD_repaintedByParent(e,this.updateQueue,t,s)&&e.internalUpdate(e._overlay?this.fctx:this.ctx)}DLZMOD_paintLeftOut(this),this.updateQueue.length=0}",
    ),
    (
        # the card's fill only where it shows; its path stays for the border
        "pad editor: the card",
        't.fRect(Color.bgOld,e,e,this.ww,this.h-2*e,2*e),t.lineWidth=2,t.strokeStyle="#444",t.stroke()',
        'DLZMOD_padCard(t,e,e,this.ww,this.h-2*e,2*e),t.lineWidth=2,t.strokeStyle="#444",t.stroke()',
    ),
    (
        # the page's own paint under the strips with a colour of their own
        "full redraw: the Overview's background",
        "this.arrange()}paint(t){super.paint(t)}},ChSelector",
        "this.arrange()}paint(t){DLZMOD_ovFill(this,t)||super.paint(t)}},ChSelector",
    ),
    (
        # in the strip's own colour; the channel selector's copy of the name (a) stays
        "full redraw: a strip's name plate",
        "t.fRect(E,e,i,s,this.botHeight)",
        "(a||DLZMOD_plateNeeded(this,E))&&t.fRect(E,e,i,s,this.botHeight)",
    ),
    (
        # the mixer's screen: every drawing property set is sent to glesgui from here (in a browser
        # the mod wraps the canvas itself, DLZMOD_tokens)
        "theme: colours written into the code",
        "set:i=>{let a={obj:t,call:s,args:[i]};",
        "set:i=>{i=DLZMOD_drawColor(s,i);let a={obj:t,call:s,args:[i]};",
    ),
    (
        "theme: the Overview's background",
        "MainMixer=class extends GenericMixer{constructor(t){super(t,{bgColor:Color.black,margin:2}),",
        'MainMixer=class extends GenericMixer{constructor(t){super(t,{bgColor:DLZMOD_ovColor("bg",Color.black),margin:2}),',
    ),
    (
        # an aux mix colours the knobs itself (knobColor: the aux's colour), that stays (DLZMOD_knobColor)
        "theme: the Overview's fader knobs",
        "Color.channel[s]||Color.white,t.fillCircle(0|e,0|i,o),o-=3.5)}t.fillStyle=this.knobColor||Color.white,t.fillCircle(0|e,0|i,o)",
        "Color.channel[s]||Color.white,t.fillCircle(0|e,0|i,o),o-=3.5)}t.fillStyle=DLZMOD_knobColor(this.knobColor),t.fillCircle(0|e,0|i,o)",
    ),
    (
        "theme: button outlines",
        "paintBody(t){t.beginPath(),t.fillStyle=this.colors[+this.state];let e=this.border/2;",
        "paintBody(t){DLZMOD_outline(this),t.beginPath(),t.fillStyle=this.colors[+this.state];let e=this.border/2;",
    ),
    (
        # app.setPage shows the header on every page switch (full-screen pages hide it again)
        "header: follow the Hide header setting",
        "t.topBar.show(),t.navBar.show(),t.panel.show(),e){case E_PAGE.EZASSISTANT:",
        "t.topBar.setVisible(!DLZMOD_headerHidden()),t.navBar.show(),t.panel.show(),e){case E_PAGE.EZASSISTANT:",
    ),
    (
        # on the XS the Overview's strips without a channel knob have the fader on the screen;
        # stock gives it to the virtual strips and LR by type, here by the knobs' choice
        # (DLZMOD_ctlScreen). The full-size keeps stock (no fader on the screen there)
        "controls: the screen fader for a channel without a knob",
        "(this.type===E_CH_TYPE.VIRTUAL||LITE_MODE&&this.type===E_CH_TYPE.MASTER)&&(this.mixPos2.hide(),this.sl.show())",
        "DLZMOD_ctlScreen(this)&&(this.mixPos2.hide(),this.sl.show())",
    ),
    (
        # in a browser every Overview strip has the fader (DLZMOD_ctlScreen says so there), also
        # the channels with a knob or fader on the mixer; its knob in the channel's colour like the
        # virtual strips'. Chained on the patch above; the mixer's own screen is not EXTERNAL
        "browser: a fader on every channel",
        "DLZMOD_ctlScreen(this)&&(this.mixPos2.hide(),this.sl.show())",
        "DLZMOD_ctlScreen(this)&&(this.mixPos2.hide(),this.sl.show(),DLZMOD_browserFader(this))",
    ),
    (
        # the full-size's Automix branch of the same sync hides the meter and level marks but
        # not the fader (stock never shows one there): a browser's fader would stay on top of the
        # Automix buttons. A no-op on the mixer's own screen; the XS never takes that branch
        "browser: no fader over the Automix buttons",
        "this.amix_btns.forEach((t=>t.show())),this.swAmix.show(),",
        "this.amix_btns.forEach((t=>t.show())),this.swAmix.show(),this.sl&&this.sl.hide(),",
    ),
    (
        # the same strips get its layout (room for the fader, the mute/solo buttons when selected:
        # only the strips that have them, the virtual strips and LR, else a gap under the strip);
        # a virtual strip or LR with a knob runs it unselected, back to the plain layout
        "controls: the screen fader's layout follows the knobs",
        "LITE_MODE)switch(this.type){case E_CH_TYPE.MASTER:case E_CH_TYPE.VIRTUAL:let t=this.isSelected()",
        "LITE_MODE)switch(DLZMOD_ctlScreen(this)?E_CH_TYPE.MASTER:this.type){case E_CH_TYPE.MASTER:"
        "case E_CH_TYPE.VIRTUAL:let t=DLZMOD_ctlScreen(this)&&!!this.bMute&&this.isSelected()",
    ),
    (
        # the pads' mute on the screen (DLZMOD_padsMute): both models' pads have only a solo button;
        # made with the strip's widgets, its layout from the strip's sync (DLZMOD_padsMuteLayout)
        "pads: the mute button on the screen",
        'postfix:"solo"})}VUDEMO&&(',
        'postfix:"solo"})}DLZMOD_padsMute(this),VUDEMO&&(',
    ),
    (
        "pads: the mute button follows the selection on the full-size too",
        "LITE_MODE&&e.curPage===E_PAGE.OVERVIEW&&(selectedStrip&&selectedStrip.sync(),prevSelectedStrip&&prevSelectedStrip.sync())",
        "(LITE_MODE||DLZMOD_padsSel(selectedStrip,prevSelectedStrip))&&e.curPage===E_PAGE.OVERVIEW&&(selectedStrip&&selectedStrip.sync(),prevSelectedStrip&&prevSelectedStrip.sync())",
    ),
    (
        "pads: the mute button's layout",
        "}t&&this.update()}initWidgets(){var t=this;let e=14,i=25",
        "}DLZMOD_padsMuteLayout(this),t&&this.update()}initWidgets(){var t=this;let e=14,i=25",
    ),
    (
        # the Overview's knobs next to the screen: one set to another level shows and moves that one
        # (DLZMOD_ctlSideKnobs, through the knobs' stand-in keys)
        "controls: the Overview's knobs next to the screen",
        "SET_KNOBS(t)}initStrips(){",
        "SET_KNOBS(DLZMOD_ctlSideKnobs(t))}initStrips(){",
    ),
    (
        # the Overview's strips in the order of the channel knobs or faders, with a phones
        # strip for one on a phones mix (DLZMOD_ctlPhonesStrips, DLZMOD_ctlArrange)
        "controls: the Overview's strips follow the knobs or faders",
        "masterStrips.push(e),allStrips.push(e),this.arrange()}",
        "masterStrips.push(e),allStrips.push(e),DLZMOD_ctlPhonesStrips(this),this.arrange()}",
    ),
    (
        # a tap on a box of the knobs next to the screen opens the page of the level its knob has
        # (stock: the phones by the box's place); DLZMOD_ctlSideTap
        "controls: a side knob's box opens its level's page",
        "if(IS_LOCKED())return;let t=e/this.hh;",
        "if(IS_LOCKED())return;let t=e/this.hh;if(DLZMOD_ctlSideTap(0|t))return;",
    ),
    (
        # on the Aux page the box that has that phones mix is marked (DLZMOD_ctlSideSlot)
        "controls: the Aux page marks the phones' box",
        "if(app.curPage===E_PAGE.AUX){let e=app.pageAux.aux;",
        "if(app.curPage===E_PAGE.AUX){let e=DLZMOD_ctlSideSlot(app.pageAux.aux);",
    ),
    (
        # the Channel page's row of channels in the Overview's order, a channel in a phones strip's
        # place (DLZMOD_ctlChOrder)
        "controls: the Channel page's row follows the knobs or faders",
        "setStrips(t){this.strips=t.filter((t=>t)),this.sync(),this.update()}",
        "setStrips(t){this.strips=DLZMOD_ctlChOrder(this,t.filter((t=>t))),this.sync(),this.update()}",
    ),
    (
        # and a tap on it selects the channel in that place (stock: by Mackie's list's place)
        "controls: the Channel page's row taps by its own order",
        "ondown(t,e){let i=t/this.ww|0;allStrips[i]&&allStrips[i].select(),this.update()}",
        "ondown(t,e){let i=t/this.ww|0;this.strips[i]&&this.strips[i].select(),this.update()}",
    ),
    (
        # the order again whenever the Overview shows (its width known by then: the strips narrower
        # when more than fit)
        "controls: the strips' order when the Overview shows",
        "MainMixer\",this.applyParams.apply(this,arguments)}onShow(){this.setKnobs()}",
        "MainMixer\",this.applyParams.apply(this,arguments)}onShow(){DLZMOD_ctlArrange(this),this.setKnobs()}",
    ),
    (
        "settings: the mod's tabs",
        "let t=[lang.SYSTEM,lang.BLUETOOTH_SD,lang.ROUTING_RECORDING,lang.ABOUT];",
        'let t=[lang.SYSTEM,lang.BLUETOOTH_SD,lang.ROUTING_RECORDING,lang.ABOUT,...DLZMOD_tabLabels()];',
    ),
    (
        "settings: Modded tab in mod yellow (the accent colour with a theme)",
        "text:t[e],opaque:!1,colors:[Color.subNavButtonBg,Color.main],",
        "text:t[e],opaque:!1,colors:[Color.subNavButtonBg,4===e?DLZMOD_accent():Color.main],",
    ),
    (
        "settings: show the mod's tabs",
        "case 3:this.about.show(),this.about2.show()}",
        "case 3:this.about.show(),this.about2.show();break;"
        "case 5:this.dlzmodCtl[0].show(),this.dlzmodCtl[1].show();break;default:DLZMOD_showTab(this)}",
    ),
    (
        "settings: create the mod's tabs",
        "this.pages=[this.layout,this.bright,this.bt,this.sd,this.usb,this.rec2,this.rec,this.about,this.about2,this.stream]",
        "this.dlzmod=DLZMOD_settingsPages(this,l),this.dlzmodCtl=DLZMOD_controlsPage(this,l),"
        "this.pages=[this.layout,this.bright,this.bt,this.sd,this.usb,this.rec2,this.rec,this.about,this.about2,this.stream,...this.dlzmod.list,...this.dlzmodCtl]",
    ),
    (
        # Mackie's settings class: onResize (equal tab widths) + paint, directly followed by
        # PageSamples, whose identical onResize/paint is followed by SampleInfo instead
        "settings: tabs as wide as their text, yellow underline on Modded",
        "onResize(){if(this.banks){let t=this.banks.length,e=2,i=(this.w-e*(t-1))/t|0,s=this.w-(i*t+e*(t-1));"
        "this.banks.forEach(((t,a)=>t.setGeometry((i+e)*a,null,i+(a===this.banks.length-1?s:0),null)))}}"
        "paint(t){t.fRect(this.bgColor,0,0,this.w,this.h),t.fRect(Color.subNavButtonSeparator,0,0,this.w,40),"
        "t.fRect(Color.main,0,40,this.w,2)}},PageSamples=class",
        "onResize(){DLZMOD_layoutTabs(this)}"
        "paint(t){t.fRect(this.bgColor,0,0,this.w,this.h),t.fRect(Color.subNavButtonSeparator,0,0,this.w,40),"
        "t.fRect(4===this.page?DLZMOD_accent():Color.main,0,40,this.w,2)}},PageSamples=class",
    ),
    (
        # booted from SD, the only SD slot holds the boot card: FORMAT SD would wipe the running
        # system (server.js refuses it too, see SERVER_PATCHES)
        "settings: disable Format SD Card",
        'getState:function(){this.enabled=Data.get("sd")!==E_SD_STATUS.REMOVED},'
        'onPress:()=>{let t=Data.get("sd");t!==E_SD_STATUS.REMOVED&&new PopupConfirm',
        'getState:function(){this.enabled=!1},'
        'onPress:()=>{let t=Data.get("sd");!1&&t!==E_SD_STATUS.REMOVED&&new PopupConfirm',
    ),
    (
        # the Bluetooth name on Mackie's Bluetooth panel: a Rename button left of Unpair...,
        # which gives it half its width (DLZMOD_btNameRow); the name between the status and the
        # buttons (DLZMOD_btNamePaint); its state asked for when the tab is picked and when Settings
        # shows on that tab (DLZMOD_btNameAsk)
        "bluetooth name: Unpair on the right half",
        'this.unpair=new E1Button(this,{anchors:[0,null,null,i,!0,!1],text:lang.UNPAIR+"...",size:[230,50],',
        'this.unpair=new E1Button(this,{anchors:[null,null,30,i],text:lang.UNPAIR+"...",size:[105,50],',
    ),
    (
        "bluetooth name: the Rename button",
        'this.regKey("settings.bt.enabled"),this.regKey("btStatus")},paint:function(t){PAINT_WINDOW_BG.call(this,t);',
        'this.regKey("settings.bt.enabled"),this.regKey("btStatus"),DLZMOD_btNameRow(this,i)},'
        'paint:function(t){PAINT_WINDOW_BG.call(this,t);',
    ),
    (
        "bluetooth name: the name on the panel",
        't.drawText(r,i,a-20+64+8,{max:this.w-4,font:Font.font(500,"16pt"),align:"center"})}}),this.sd=new Widget',
        't.drawText(r,i,a-20+64+8,{max:this.w-4,font:Font.font(500,"16pt"),align:"center"}),DLZMOD_btNamePaint(t,this)}}),'
        'this.sd=new Widget',
    ),
    (
        "bluetooth name: the state when its tab is picked",
        "case 1:this.bt.show(),this.sd.show(),this.usb.show();break;",
        "case 1:this.bt.show(),this.sd.show(),this.usb.show(),DLZMOD_btNameAsk();break;",
    ),
    (
        # back to Settings on the tab it was left on: no setPage, only the page's onShow
        "bluetooth name: the state when Settings shows on its tab",
        "this.initWidgets(),this.setPage(0)}onShow(){this.sync(),this.setKnobs()}",
        "this.initWidgets(),this.setPage(0)}onShow(){this.sync(),this.setKnobs(),1===this.page&&DLZMOD_btNameAsk()}",
    ),
    (
        "settings: hide Format SD Card",
        "text:lang.FORMAT_SD_CARD,size:[230,50]",
        "text:lang.FORMAT_SD_CARD,visible:!1,size:[230,50]",
    ),
    (
        "settings: note in the SD panel that the mod runs from this card",
        'PAINT_WINDOW_BG.call(this,t),t.drawText(lang.SD_CARD,this.w/2|0,e,'
        '{color:Color.white,font:s,align:"center",valign:"middle"});',
        'PAINT_WINDOW_BG.call(this,t),t.drawText(lang.SD_CARD,this.w/2|0,e,'
        '{color:Color.white,font:s,align:"center",valign:"middle"}),DLZMOD_paintSdNote(t,this);',
    ),
    (
        # after the bar, before the peak line: yellow/red zones and dB notches (DLZMOD_vuPaint);
        # e = full length, s = bar length in VUMeter.paint
        "meters: yellow and red zones, dB notches",
        "t.fillRect(0,this.h-s,this.w,s)}if(this.havePeak){",
        "t.fillRect(0,this.h-s,this.w,s)}DLZMOD_vuPaint(this,t,s,e);if(this.havePeak){",
    ),
    (
        # parseVuData: l = the strip's "gain" pickup, T = its index; i/o = post, t/a = pre (before
        # the gain), e = the strip: DLZMOD_vuSet feeds both bars by Display's meter mode
        "meters: Mackie / both / before the fader (Display), left/mono meter",
        "if(e.vu.setValue(i,t),",
        "if(DLZMOD_vuSet(e.vu,l,T,i,t,e),",
    ),
    (
        "meters: Mackie / both / before the fader (Display), right meter of stereo strips",
        "if(e.vu2.setValue(o,a),",
        "if(DLZMOD_vuSet(e.vu2,l,T+1,o,a,e),",
    ),
    (
        # the sound behind the EQ curve and the limiter's meters: the graph mod's levels come
        # with every VU message
        "eq spectrum, limiter: their levels",
        "function parseVuData(t){function e(e,i){",
        "function parseVuData(t){DLZMOD_rtaVu(t);DLZMOD_limVu(t);function e(e,i){",
    ),
    (
        # the master's gate (Mackie's own, hidden for the master): Strip.haveGate
        "master gate: the master has a gate",
        "haveGate(){return this.type!==E_CH_TYPE.MASTER}",
        "haveGate(){return!0}",
    ),
    (
        # the Gate switch on Advanced Controls (Easy and Enhanced layouts, PageEZControls), hidden
        # for the master by type: asks haveGate as the Pro layout's Gate tab does, so a gate switched
        # on there can be seen and switched off in the other layouts too
        "master gate: its switch on Advanced Controls",
        "e.type===E_CH_TYPE.MASTER)this.gateCompDS.gate.hide();",
        "!e.haveGate())this.gateCompDS.gate.hide();",
    ),
    (
        # the mod's mark (ground rule 9) left of the master's gate switch: on the Gate page (Pro)
        # and on Advanced Controls (Easy, Enhanced); a channel's own gate is stock and has none
        "master gate: the mod's mark on the Gate page",
        "t.drawText(lang.GATE,26,this.onoff.geomCenterY(),",
        "DLZMOD_gateMark(t,this.onoff),t.drawText(lang.GATE,26,this.onoff.geomCenterY(),",
    ),
    (
        "master gate: the mod's mark on Advanced Controls",
        "this.gate.visible&&t.drawText(lang.NOISE_GATE,26,this.gate.geomCenterY()),",
        "this.gate.visible&&(DLZMOD_gateMark(t,this.gate),t.drawText(lang.NOISE_GATE,26,this.gate.geomCenterY())),",
    ),
    (
        # the channel page's tabs (Pro): the De-Esser tab is the Limiter tab on the master
        "master gate, limiter: the Gate and De-Esser tabs on the master",
        "this.ds.enabled=e.haveDS(),this.gate.enabled=e.type!==E_CH_TYPE.MASTER",
        "this.ds.enabled=DLZMOD_limTab(this.ds,e),this.gate.enabled=e.haveGate()",
    ),
    (
        "limiter: its page, built next to the De-Esser page",
        "t.pageDs=new PageDeesser(t,{anchors:[0,[t.topBar,t.navBar,t.navBarEdit],t.panel,t.selector]}),",
        "t.pageDs=new PageDeesser(t,{anchors:[0,[t.topBar,t.navBar,t.navBarEdit],t.panel,t.selector]}),"
        "t.dlzmodLim=DLZMOD_limPage(t,{anchors:[0,[t.topBar,t.navBar,t.navBarEdit],t.panel,t.selector]}),",
    ),
    (
        # mainWidgets: what app.setPage hides before it shows a page
        "limiter: its page hidden with the others",
        "mainWidgets.push(t.pageDs),",
        "mainWidgets.push(t.pageDs),t.dlzmodLim&&mainWidgets.push(t.dlzmodLim),",
    ),
    (
        "limiter: the De-Esser tab shows it on the master",
        "case E_PAGE.DS:t.pageDs.show();break;",
        "case E_PAGE.DS:DLZMOD_limOrDs(t).show();break;",
    ),
    (
        # another channel picked while the De-Esser tab is open: from the master's Limiter to a
        # mic's De-Esser and back, or to Setup where neither exists (stock: Setup without a de-esser)
        "limiter: another channel picked on the De-Esser tab",
        "e.curPage!==E_PAGE.DS||t.haveDS()||e.setPage(E_PAGE.SETUP)",
        "e.curPage!==E_PAGE.DS||DLZMOD_limReselect(e,t)",
    ),
    (
        # the channel page opened again on the tab last used
        "limiter: the De-Esser tab remembered on the master",
        "i!==E_PAGE.DS||s.haveDS()||(i=e[0])",
        "i!==E_PAGE.DS||DLZMOD_limHasTab(s)||(i=e[0])",
    ),
    (
        "eq spectrum: the EQ page shown or hidden",
        'onShow(){this.syncBandSelection(!0),Data.regWidget("eqBand",this.syncEqBandCall),this.sync()}'
        'onHide(){Data.unRegWidget("eqBand",this.syncEqBandCall)}',
        'onShow(){DLZMOD_rtaShown(this,!0),this.syncBandSelection(!0),Data.regWidget("eqBand",this.syncEqBandCall),this.sync()}'
        'onHide(){DLZMOD_rtaShown(this,!1),Data.unRegWidget("eqBand",this.syncEqBandCall)}',
    ),
    (
        # PageEQ.sync: the selected channel (its key prefix, "i.0.", "m." ...) onto the page
        "eq spectrum: the EQ page's channel",
        "sync(t){let e=SELECTED();if(!e)return;let i=e.prefix;this.eq.setPrefix(i),",
        "sync(t){let e=SELECTED();if(!e)return;let i=e.prefix;DLZMOD_rtaSync(this,i),this.eq.setPrefix(i),",
    ),
    (
        # PageEQ.initWidgets: the EQ switch moves up in its box, the Spectrum switch goes under it
        "eq spectrum: the Spectrum switch under the EQ switch",
        "this.eq.bands[0]._bypass=1,this.onoff=new Switcher(this,{anchors:[116,55],size:[76,48],bgColors:[Color.buttonBg,this.color],knobMargin:2,inverted:!0}),",
        "this.eq.bands[0]._bypass=1,this.onoff=new Switcher(this,{anchors:[116,DLZMOD_rtaSwitchY()],size:[76,48],bgColors:[Color.buttonBg,this.color],knobMargin:2,inverted:!0}),"
        "this.dlzmodSpectrum=DLZMOD_rtaSwitch(this),",
    ),
    (
        # PageEQ.paint: the labels next to its switches, directly followed by PageGate
        "eq spectrum: the Spectrum switch's label",
        "this.hpf&&t.drawText(lang.HPF,26,this.hpf.geomCenterY())}},PageGate=class",
        "this.hpf&&t.drawText(lang.HPF,26,this.hpf.geomCenterY()),DLZMOD_rtaLabel(this,t)}},PageGate=class",
    ),
    (
        # the server refuses the System Lock PIN and a factory reset from other devices; in a
        # browser Mackie's UI would lock or "reset" only itself, so there the buttons are grey, with a
        # line under them (DLZMOD_external is known before the pages are built)
        "remote: System Lock grey in a browser",
        "text:lang.SYSTEM_LOCK,",
        "text:lang.SYSTEM_LOCK,enabled:!DLZMOD_external(),",
    ),
    (
        "remote: the line under System Lock in a browser",
        "this.langs&&t.drawText(lang.LANGUAGE,this.w/2|0,this.langs.geomTop()-21)",
        "this.langs&&t.drawText(lang.LANGUAGE,this.w/2|0,this.langs.geomTop()-21),DLZMOD_screenLine(t,this.lock)",
    ),
    (
        # the server refuses it from other devices, and stock's question would do nothing there
        "remote: Format USB Drive grey in a browser",
        'getState:function(){this.enabled=Data.get("usb")!==E_USB_STATUS.REMOVED},',
        'getState:function(){this.enabled=!DLZMOD_external()&&Data.get("usb")!==E_USB_STATUS.REMOVED},',
    ),
    (
        "remote: the line under Format USB Drive in a browser",
        't.drawText(lang.USB_DRIVE,this.w/2|0,e,{color:Color.white,font:s,align:"center",valign:"middle"});',
        't.drawText(lang.USB_DRIVE,this.w/2|0,e,{color:Color.white,font:s,align:"center",valign:"middle"}),'
        'DLZMOD_screenLine(t,this.format);',
    ),
    (
        # a red dot on the cogwheel while a new version is out that the Modded tab has not shown
        # yet (DLZMOD_dot; the mixer's own screen only)
        "updates: a dot on the cogwheel for a new version",
        "getVal:()=>app.curPage===E_PAGE.SETTINGS,onToggleON:()=>app.setPage(E_PAGE.SETTINGS),"
        "onToggleOFF:()=>app.setPage(E_PAGE.OVERVIEW)}),this.sync()}",
        "getVal:()=>app.curPage===E_PAGE.SETTINGS,onToggleON:()=>app.setPage(E_PAGE.SETTINGS),"
        "onToggleOFF:()=>app.setPage(E_PAGE.OVERVIEW)}),DLZMOD_dot(this.settings),this.sync()}",
    ),
    (
        # a mixer locked on its screen shows the lock in the browser too: tapping it says where to unlock
        "remote: unlocking only on the mixer's own screen",
        'ondown(){Data.get("lock")&&new PopupLock(app)}',
        'ondown(){Data.get("lock")&&(DLZMOD_screenOnly()||new PopupLock(app))}',
    ),
    (
        # (the other Factory Reset, on the System tab's brightness card, Mackie hides itself, everywhere)
        "remote: Factory Reset (About) grey in a browser",
        "this.factoryReset=new E1Button(this,{anchors:[0,210,null,null,!0],text:lang.FACTORY_RESET,",
        "this.factoryReset=new E1Button(this,{anchors:[0,210,null,null,!0],enabled:!DLZMOD_external(),"
        "text:lang.FACTORY_RESET,",
    ),
    (
        "remote: the line under Factory Reset (About) in a browser",
        "t.drawText(lang.DEMO_MODE,e-120,this.demo.geomCenterY(),",
        "DLZMOD_screenLine(t,this.factoryReset),t.drawText(lang.DEMO_MODE,e-120,this.demo.geomCenterY(),",
    ),
    (
        # a download button on the Media page, left of Sort, in a browser and in a recordings
        # folder only (DLZMOD_mediaDownloadButton); e = the page's button style
        "media: download recordings in a browser",
        "this.bSort=new E1ToggleButton(this,{anchors:[316,-214,",
        "this.bDownload=DLZMOD_mediaDownloadButton(this,e),this.bSort=new E1ToggleButton(this,{anchors:[316,-214,",
    ),
    (
        # each row's size and date (DLZMOD_mediaRow), from MEDIA_DIR's answer
        "media: sizes and dates with the list",
        "this.list.setItems(t.list.filter((t=>!/[.]rbank$/.test(t)))||[])",
        "this.list.setItems(DLZMOD_mediaKeep(this.list,t).filter((t=>!/[.]rbank$/.test(t)))||[])",
    ),
    (
        "media: sizes and dates in the rows",
        "customItemPaint:function(t,e,i,s,a){if(a){",
        "customItemPaint:function(t,e,i,s,a){DLZMOD_mediaRow(this,t,e,i,s);if(a){",
    ),
    (
        # a name ends left of the size (Mackie cuts at 48 characters only)
        "media: names end left of the size",
        'textTransform:t=>(t&&t.length>48&&(t=$F.shortenMid(t,48)),t)}),SITE_DEMO&&this.list.setItems(["Dir A',
        'textTransform:function(t){return DLZMOD_mediaName(this,t)}}),SITE_DEMO&&this.list.setItems(["Dir A',
    ),
    (
        # Settings, Recording / Routing: a fourth switch under Bypass Processing, Post-Fader and
        # One-Tap Record (DLZMOD_recDateRow), set back by the panel's reset button with them
        "recording: date and time in names, the switch",
        '["settings.rec.onetap",lang.ONETAP_RECORD,0]];this.sws2=[]',
        '["settings.rec.onetap",lang.ONETAP_RECORD,0],DLZMOD_recDateRow()];this.sws2=[]',
    ),
    (
        # the four switches closer together, so the fourth fits in the panel
        "recording: date and time in names, the rows",
        "anchors:[null,175+64*e+15,18]",
        "anchors:[null,DLZMOD_recRowY(e),18]",
    ),
    (
        # rec2's paint, after the labels: the mod's mark next to the new one (the last row)
        "recording: date and time in names, the mod's mark",
        'let e=Data.get("recState");e&&e!=E_REC_STATE.FULL&&t.drawText(lang.RECORDING_IN_PROGRESS+"*",this.w/2|0,24',
        'DLZMOD_stockMark(t,this.sws2[this.sws2.length-1]);'
        'let e=Data.get("recState");e&&e!=E_REC_STATE.FULL&&t.drawText(lang.RECORDING_IN_PROGRESS+"*",this.w/2|0,24',
    ),
    (
        # the record button's release (stock does nothing for a greyed-out button: a format that is
        # not supported, a full card)
        "recording: a press on the greyed-out record button says why (DLZMOD_recButtonRefused)",
        'IS_DISK_IN()){if(!this.disabled){let t=Data.get("recState");switch(t){case E_REC_STATE.READY:$NET.cmd(E_CMD.REC_START)',
        'IS_DISK_IN()){if(this.disabled)DLZMOD_recButtonRefused();if(!this.disabled){let t=Data.get("recState");'
        'switch(t){case E_REC_STATE.READY:$NET.cmd(E_CMD.REC_START)',
    ),
    (
        # the player's title line without "DLZ|Creator - " in front of recordings (DLZMOD_trackName)
        "player: recording names without the artist",
        'let e=Data.get("player.name");if(e){',
        'let e=DLZMOD_trackName(Data.get("player.name"));if(e){',
    ),
    (
        # at every (re)connect, after the hub's INIT: a browser gives the mixer its time
        # (DLZMOD_connected; the server takes it forward only, without internet)
        "time: a browser's clock when it connects",
        'onConnect:function(){this.cmd("INIT")},',
        'onConnect:function(){this.cmd("INIT"),DLZMOD_connected()},',
    ),
    (
        # the screen's frame timer (node has no requestAnimationFrame) waits 17 ms minus the time
        # since the last frame by the wall clock: a clock set back (chrony after a time set ahead)
        # stops every frame for as long as the jump [device: 91 s]. DLZMOD_frameNow never jumps
        "time: the screen's frames on a clock that never jumps",
        "let i=Date.now(),s=Math.max(0,17-(i-lastTime))",
        "let i=DLZMOD_frameNow(),s=Math.max(0,17-(i-lastTime))",
    ),
    (
        # next to Mackie's firmware popups: the drop-in update's result (DLZMOD_UPDATE_NOTE, once,
        # until its OK) and the installed build, last refusal and waiting update for the Modded tab
        # (DLZMOD_UPDATE_STATUS), sent by the server mod when the screen has loaded
        "update: popup after a drop-in update, status on the Modded tab",
        "$NET.addCallback(E_CMD.FIRMWARE_UPDATE_SUCCESS,(()=>showFirmwareUpdateSuccessPopup())),",
        "$NET.addCallback(E_CMD.FIRMWARE_UPDATE_SUCCESS,(()=>showFirmwareUpdateSuccessPopup())),"
        '$NET.addCallback("DLZMOD_UPDATE_NOTE",(t=>DLZMOD_showUpdateNote(t))),'
        # after a fresh install, once, on the mixer's own screen
        '$NET.addCallback("DLZMOD_WELCOME",(()=>DLZMOD_welcome())),'
        '$NET.addCallback("DLZMOD_REC_REFUSED",(t=>DLZMOD_showRecRefused(t))),'
        '$NET.addCallback("DLZMOD_UPDATE_STATUS",(t=>DLZMOD_setUpdateStatus(t))),'
        # an update waits for Install (asked on the mixer's own screen), and Install's answer
        '$NET.addCallback("DLZMOD_UPDATE_ASK",(t=>DLZMOD_askUpdate(t))),'
        '$NET.addCallback("DLZMOD_UPDATE_APPROVED",(t=>DLZMOD_updateApproved(t))),'
        # Restart Now's answer
        '$NET.addCallback("DLZMOD_UPDATE_RESTARTING",(t=>DLZMOD_restartAnswer(t))),'
        # Go Back's answer (to the version before the last update)
        '$NET.addCallback("DLZMOD_UPDATE_REVERTED",(t=>DLZMOD_updateReverted(t))),'
        # Load Settings: the question on the mixer's own screen, and the answer to its Load
        '$NET.addCallback("DLZMOD_SETTINGS_ASK",(t=>DLZMOD_askSettings(t))),'
        '$NET.addCallback("DLZMOD_SETTINGS_RESULT",(t=>DLZMOD_settingsResult(t))),'
        # Save Settings, Load Settings and Save Logs on the mixer itself: the files found, the outcome
        '$NET.addCallback("DLZMOD_FILES_LIST",(t=>DLZMOD_filesListed(t))),'
        '$NET.addCallback("DLZMOD_FILES_RESULT",(t=>DLZMOD_filesResult(t))),'
        # the installer's backup on the card: its state, and Delete Backup's answer
        '$NET.addCallback("DLZMOD_BACKUP_STATE",(t=>DLZMOD_setBackupState(t))),'
        '$NET.addCallback("DLZMOD_BACKUP_RESULT",(t=>DLZMOD_backupResult(t))),'
        # the Bluetooth name's state, and a rename's answer
        '$NET.addCallback("DLZMOD_BT_NAME_STATE",(t=>DLZMOD_setBtName(t))),'
        '$NET.addCallback("DLZMOD_BT_NAME_RESULT",(t=>DLZMOD_btNameResult(t))),'
        '$NET.addCallback("DLZMOD_BT_NAME_CHANGED",(()=>DLZMOD_btNameChanged())),'
        # the card is not in the mixer it was made for (sd-system/dlzmod-cardcheck): every start
        '$NET.addCallback("DLZMOD_CARD_NOTE",(t=>DLZMOD_showCardNote(t))),'
        # Network / Time and Modded: status, Wi-Fi scan list, outcome of a change
        '$NET.addCallback("DLZMOD_NET_STATE",(t=>DLZMOD_setNetState(t))),'
        '$NET.addCallback("DLZMOD_WIFI_LIST",(t=>DLZMOD_setWifiList(t))),'
        '$NET.addCallback("DLZMOD_NET_RESULT",(t=>DLZMOD_netResult(t))),'
        # Remote Control: a browser that is not paired any more, a device paired without anybody at the mixer
        '$NET.addCallback("DLZMOD_UNPAIRED",(()=>DLZMOD_unpaired())),'
        '$NET.addCallback("DLZMOD_DEVICE_ADDED",(t=>DLZMOD_deviceNote(t))),'
        # Network / Time: the zone set, the outcome of a change
        '$NET.addCallback("DLZMOD_TIME_STATE",(t=>DLZMOD_setTimeState(t))),'
        '$NET.addCallback("DLZMOD_KNOB",(t=>DLZMOD_knobStep(t))),'
        # the idle knob or fader of a linked pair turned
        '$NET.addCallback("DLZMOD_LINK",(t=>DLZMOD_linkTurned(t))),'
        '$NET.addCallback("DLZMOD_TIME_RESULT",(t=>DLZMOD_timeResult(t))),'
        # Check for Updates on the Modded tab, and the check by itself: the latest release
        '$NET.addCallback("DLZMOD_RELEASE_STATE",(t=>DLZMOD_setRelease(t))),'
        # the channel icons' names for the picker's More search
        '$NET.addCallback("DLZMOD_ICONS_LIST",(t=>DLZMOD_setIconNames(t))),',
    ),
    # the fourth EQ band: the screen's copy of the state's defaults (server patches), and the EQ
    # page's Reset
    (
        "eq, four bands: the defaults' frequencies",
        "DEFAULT_EQ_FREQS=[200,1e3,5e3]",
        "DEFAULT_EQ_FREQS=[200,1e3,5e3,1e4]",
    ),
    (
        "eq, four bands: the state's keys",
        '"FLAT";for(let s=0;s<3;s++){let a=`${e}${i}b${s+1}`;',
        '"FLAT";for(let s=0;s<4;s++){let a=`${e}${i}b${s+1}`;',
    ),
    # the EQ page: the band is built from its line in bandsConfig, in Mackie's spare band colour.
    # The rest of the page counts three bands in these places
    (
        "eq, four bands: the page's band",
        '["bell","b3",Color.eqBands[3],3,$F.FREQtoV(DEFAULT_EQ_FREQS[2]),!0,!1,.5,VotEqQ(EQ_DEF_Q),1]]]',
        '["bell","b3",Color.eqBands[3],3,$F.FREQtoV(DEFAULT_EQ_FREQS[2]),!0,!1,.5,VotEqQ(EQ_DEF_Q),1],'
        '["bell","b4",Color.eqBands[4],4,$F.FREQtoV(DEFAULT_EQ_FREQS[3]),!0,!1,.5,VotEqQ(EQ_DEF_Q),1]]]',
    ),
    (
        "eq, four bands: the knob panel's title",
        'lang.BAND+" 2",lang.BAND+" 3"][s]',
        'lang.BAND+" 2",lang.BAND+" 3",lang.BAND+" 4"][s]',
    ),
    (
        "eq, four bands: the panel follows the band's frequency",
        'e+"eq.b2.freq",e+"eq.b3.freq"]',
        'e+"eq.b2.freq",e+"eq.b3.freq",e+"eq.b4.freq"]',
    ),
    (
        "eq, four bands: the panel follows the band's gain",
        'e+"eq.b2.gain",e+"eq.b3.gain"]',
        'e+"eq.b2.gain",e+"eq.b3.gain",e+"eq.b4.gain"]',
    ),
    (
        "eq, four bands: the panel follows the band's Q",
        'e+"eq.b2.q",e+"eq.b3.q"]',
        'e+"eq.b2.q",e+"eq.b3.q",e+"eq.b4.q"]',
    ),
    (
        # faderlink only drives keys in its table, and eq.b4.* is not: the knobs go through the stand-ins
        "eq, four bands: the knobs",
        "SET_KNOBS(n)}sync(t){",
        "SET_KNOBS(DLZMOD_eqKnobs(n,e,r))}sync(t){",
    ),
    (
        # the full-size's fifth knob: eqBand moves 0.1833 a click within 0.1333-0.8667, less than a
        # band's 0.25, so turning passes every band
        "eq, four bands: the band knob's text",
        'valueText:t=>["B1","B2","B3"][3*t|0]||""',
        'valueText:t=>["B1","B2","B3","B4"][4*t|0]||""',
    ),
    (
        "eq, four bands: eqBand to the selected band",
        "Util.bound(1+3*e|0,1,3)",
        "Util.bound(1+4*e|0,1,4)",
    ),
    (
        "eq, four bands: the selected band to eqBand",
        "Util.bound((t-1)/3+1/6,0,1)",
        "Util.bound((t-1)/4+1/8,0,1)",
    ),
    (
        "eq, four bands: Reset",
        '"b3.type":"bell","hp.bypass":1',
        '"b3.type":"bell","b4.bypass":0,"b4.freq":DEFAULT_EQ_FREQS[3],"b4.gain":0,"b4.q":EQ_DEF_Q,'
        '"b4.slope":12,"b4.type":"bell","hp.bypass":1',
    ),
    # the headphone page (PageAux): a Hear Solo switch per headphone (a.N.dlzmodSolo, the graph
    # patches) under the Color button, and the computer send on the USB pair chosen for the headphone
    # (a.N.dlzmodUsb; stock: one headphone at a time, on USB 3-4)
    (
        "headphones: the state's Hear Solo and USB pair",
        't[i+"send2ndi"]=0}for(let e=0;e<chConfig.fx;e++)',
        't[i+"send2ndi"]=0,t[i+"dlzmodSolo"]=0===e?1:0,t[i+"dlzmodUsb"]=e}for(let e=0;e<chConfig.fx;e++)',
    ),
    (
        "headphones: the Hear Solo switch and the USB pair's button",
        "this.enabled=(!t||this.value)&&Data.get(\"settings.ndi.mode\")>0}}),this.bclrs=[]",
        "this.enabled=(!t||this.value)&&Data.get(\"settings.ndi.mode\")>0}}),"
        "this.dlzmodSolo=DLZMOD_hpSoloSwitch(this,e),this.dlzmodUsb=DLZMOD_hpUsbButton(this,e),this.bclrs=[]",
    ),
    (
        "headphones: each sends to the computer on its own",
        'let t=!1;for(let e=0;e<chConfig.aux;e++)t=t||Data.get(`a.${e}.send2usb`);'
        'this.enabled=(!t||this.value)&&!Data.get("settings.rec.toComputer")',
        'this.enabled=!Data.get("settings.rec.toComputer")',
    ),
    (
        # stock hides Send to USB while recording to a computer: the pair's button with it
        "headphones: the USB pair's button shown with its switch",
        'this.sw.setVisible(0===Data.get("settings.rec.toComputer")),',
        'this.sw.setVisible(0===Data.get("settings.rec.toComputer")),DLZMOD_hpUsbSync(this),',
    ),
    (
        "headphones: the page's headphone",
        'this.sw.setKey(e+"send2usb"),',
        'this.sw.setKey(e+"send2usb"),this.dlzmodUsb.setKey(e+"dlzmodUsb"),'
        'this.dlzmodSolo.setKey(e+"dlzmodSolo"),',
    ),
    (
        "headphones: the labels of Hear Solo and Send to USB",
        "this.ndi&&this.ndi.visible&&t.drawText(lang.SEND_TO_NDI,this.ndi.geomCenterX(),this.ndi.y-10-2,{dy:18}),",
        "this.ndi&&this.ndi.visible&&t.drawText(lang.SEND_TO_NDI,this.ndi.geomCenterX(),this.ndi.y-10-2,{dy:18}),"
        "DLZMOD_hpSoloLabel(this,t),DLZMOD_hpUsbLabel(this,t),",
    ),
    # the pad editor's Ducking page (Pads, a pad in Control mode): the ducking settings
    # (DLZMOD_duck*) in place of stock's text; built with the page's own widgets, shown by its sync
    # on the Ducking mode only
    (
        "ducking: the settings' widgets",
        "this.fadeExcl=new E1Switcher(this,{anchors:[216,445,null,null,!0],text:lang.EXCLUDE_CHANNEL_1})}",
        "this.fadeExcl=new E1Switcher(this,{anchors:[216,445,null,null,!0],text:lang.EXCLUDE_CHANNEL_1}),"
        "this.dlzmodDuck=DLZMOD_duckWidgets(this)}",
    ),
    (
        # with the mode's knobs next to the screen: Ducking's and Fade's (DLZMOD_padKnobs)
        "ducking: the settings shown on the Ducking page",
        "this.lFadeOut.hide(),this.lFadeIn.hide(),a){",
        "this.lFadeOut.hide(),this.lFadeIn.hide(),DLZMOD_duckShow(this,a,s),a){",
    ),
    (
        "ducking: the settings' labels",
        "case E_PAD_CONTROL_MODE.DUCKING:e.drawText(wrapText(lang.DUCKING_TEXT,52,24),i,s+80,{...n})}",
        "case E_PAD_CONTROL_MODE.DUCKING:DLZMOD_duckPaint(this,e)}",
    ),
    (
        # what the Sleep mode does, where stock writes each mode's text (i, s, n: its place, style)
        "sleep: the pad editor's Sleep mode, its text",
        "case E_PAD_CONTROL_MODE.DUCKING:DLZMOD_duckPaint(this,e)}",
        "case E_PAD_CONTROL_MODE.DUCKING:DLZMOD_duckPaint(this,e);break;"
        'case"sleep":e.drawText(wrapText(DLZMOD_sleepPadText(),52,24),i,s+80,{...n})}',
    ),
    # two mics linked as a pair (DLZMOD_link*): the switch on the mic's Setup page, Pro and Standard,
    # and the chain on both mics' name plates (Overview and the Channel page's row)
    (
        # +48V moves up in its half of the panel to make room for the switch under it
        "link: the switch on the Setup page (Pro)",
        "this.phantom=new Switcher(this,{anchors:[null,48,e-10],size:[76,48],",
        "this.dlzmodLink=DLZMOD_linkSwitch(this,{anchors:[null,84,e-10],size:[76,48],knobMargin:1}),"
        "this.phantom=new Switcher(this,{anchors:[null,22,e-10],size:[76,48],",
    ),
    (
        "link: its label (Pro)",
        # before the bolt, which leaves its icon font set
        "t.drawText(lang.PLUS_48,26,this.phantom.geomCenterY()-2),",
        "t.drawText(lang.PLUS_48,26,this.phantom.geomCenterY()-2),DLZMOD_linkLabel(this,t,26),",
    ),
    (
        "link: the switch on the Setup page (Standard)",
        "this.mixminus=new Switcher(this,{anchors:[null,76,e],...r,",
        "this.dlzmodLink=DLZMOD_linkSwitch(this,{anchors:[null,76,e],...r}),"
        "this.mixminus=new Switcher(this,{anchors:[null,76,e],...r,",
    ),
    (
        "link: the switch for a mic only (Standard)",
        "sync:function(){SELECTED().haveMixMinus()?this.mixminus.show():this.mixminus.hide()",
        "sync:function(){DLZMOD_linkSync(this),SELECTED().haveMixMinus()?this.mixminus.show():this.mixminus.hide()",
    ),
    (
        "link: its label (Standard)",
        "t.drawText(lang.REVERB,26,this.rev.geomCenterY()),",
        "DLZMOD_linkLabel(this,t,26),t.drawText(lang.REVERB,26,this.rev.geomCenterY()),",
    ),
    (
        "link: the chain on a mic's name plate",
        't.drawText(this.getShortName(),e+4,i+o-70,{color:c,font:Font.font(500,"13pt"),align:"left",valign:"middle"}),',
        't.drawText(this.getShortName(),e+4,i+o-70,{color:c,font:Font.font(500,"13pt"),align:"left",valign:"middle"}),'
        "DLZMOD_linkPaint(this,t,e,i,s,a,c),",
    ),
    (
        "link: grey level marks on a mic that only follows, left",
        "t.fillStyle=Color.white,t.fillPolygon(e,a,LITE_MODE?6:3.5,3,0)",
        "t.fillStyle=DLZMOD_linkMarkColor(this),t.fillPolygon(e,a,LITE_MODE?6:3.5,3,0)",
    ),
    (
        "link: grey level marks on a mic that only follows, right",
        "t.fillStyle=Color.white,t.fillPolygon(e,a,LITE_MODE?6:3.5,3,Math.PI)",
        "t.fillStyle=DLZMOD_linkMarkColor(this),t.fillPolygon(e,a,LITE_MODE?6:3.5,3,Math.PI)",
    ),
    (
        "link: the +48V bolt makes room for the chain",
        "t.drawText($MI.bolt,a+6,o+8,",
        "t.drawText($MI.bolt,a+6+DLZMOD_linkRoom(this,-1),o+8,",
    ),
    (
        "link: the reverb dot makes room for the chain",
        "t.fillCircle(e+8,i+38+5-3+1,3)",
        "t.fillCircle(e+8+DLZMOD_linkRoom(this,1),i+38+5-3+1,3)",
    ),
    (
        "link: the delay dot makes room for the chain",
        "t.fillCircle(e+8,i+51+6-3,3)",
        "t.fillCircle(e+8+DLZMOD_linkRoom(this,1),i+51+6-3,3)",
    ),
    (
        "link: the badge that joins the two strips",
        "this.vu.visible&&this.paintMarks(t),this.paintBot(t,0,this.h-this.botHeight);",
        "this.vu.visible&&this.paintMarks(t),DLZMOD_linkBridge(this,t),this.paintBot(t,0,this.h-this.botHeight);",
    ),
    (
        "link: the badge under a strip's fader on the screen",
        "this.sl.paintBg=function(e){e.fRect(this.bgColor,0,0,this.w,this.h);",
        "this.sl.paintBg=function(e){e.fRect(this.bgColor,0,0,this.w,this.h),DLZMOD_linkBridge(t,e,this);",
    ),
    (
        "link: the Overview's strips follow it",
        'this.regKey(t.prefix+"phantom"),this.regKey(t.prefix+"fx.0.value")',
        'this.regKey(t.prefix+"phantom"),DLZMOD_linkPair(this)>=0&&DLZMOD_linkReg(this),this.regKey(t.prefix+"fx.0.value")',
    ),
    (
        "link: the Channel page's row follows it",
        'this.strips.forEach((t=>t.haveGain()&&this.regKey(t.prefix+"phantom")))',
        'this.strips.forEach((t=>t.haveGain()&&this.regKey(t.prefix+"phantom"))),DLZMOD_linkReg(this)',
    ),
    # any source on any stereo strip (DLZMOD_src*): the key in the app's state, one source button
    # in place of the 2-3 of each layout (Pro's Setup page and Standard's: the player panel, input2), the
    # mix-minus switch on every stereo strip and greyed out on a local source, and a virtual
    # channel's default icon by its source
    (
        "sources: the state's key, players",
        't[i+"src"]=0,t[i+"mixminus"]=0,',
        't[i+"src"]=0,t[i+"mixminus"]=0,t[i+"dlzmodSrc"]=-1,',
    ),
    (
        "sources: the state's key, virtual channels",
        't[i+"src"]=[0,1][e]||0,t[i+"mixminus"]=0,',
        't[i+"src"]=[0,1][e]||0,t[i+"mixminus"]=0,t[i+"dlzmodSrc"]=-1,',
    ),
    (
        "sources: the Setup page's button",
        'this.src1=new ToggleButton(this,{anchors:[e,40],...t,groupIndex:0,skey:"src"}),'
        'this.src2=new ToggleButton(this,{anchors:[e+72+4,40],...t,groupIndex:1,skey:"src"}),'
        'this.src3=new ToggleButton(this,{anchors:[null,40,e],...t,groupIndex:2,skey:"src"}),',
        'this.dlzmodSrc=DLZMOD_srcButton(this,[e,34,e],50),this.dlzmodPads=DLZMOD_srcPadsSwitch(this,[null,92,e-10]),',
    ),
    (
        "sources: the Setup page's sync",
        'sync:function(){let t=SELECTED(),e=t.getSources();this.src1.text=e[0][1],this.src1.icon=e[0][2],'
        'this.src2.text=e[1][1],this.src2.icon=e[1][2],e[2]?(this.src3.show(),this.src3.text=e[2][1],'
        'this.src3.icon=e[2][2],this.src3.iconFont=getIconFont(e[2][2],e[2][2]===ICON_FONT.ndi?"23px":"40px")):'
        'this.src3.hide(),t.haveMixMinus()',
        'sync:function(){let t=SELECTED();DLZMOD_srcSync(this,t),t.haveMixMinus()',
    ),
    (
        "sources: the pads' panel (Pro)",
        "case E_CH_TYPE.SAMPLE:this.basic.show(),this.sends.show();break;",
        "case E_CH_TYPE.SAMPLE:this.basic.show(),this.player.show(),this.player.sync(),this.sends.show();break;",
    ),
    (
        "sources: the mod's mark (Pro)",
        "t.drawText(lang.CHANNEL_SOURCE,e,21),",
        "t.drawText(lang.CHANNEL_SOURCE,e,21),DLZMOD_srcMark(this,t),",
    ),
    (
        "sources: the Standard layout's button",
        'this.src1=new ToggleButton(this,{anchors:[e,55],...t,groupIndex:0,label:lang.SOURCE,skey:"src"}),'
        'this.src2=new ToggleButton(this,{anchors:[98,55],...t,groupIndex:1,skey:"src"}),'
        'this.src3=new ToggleButton(this,{anchors:[null,55,e],...t,groupIndex:2,skey:"src"}),',
        'this.dlzmodSrc=DLZMOD_srcButton(this,[e,46,e],50),this.dlzmodPads=DLZMOD_srcPadsSwitch(this,[null,104,e-10]),',
    ),
    (
        "sources: the Standard layout's sync",
        'sync:function(){let t=SELECTED().getSources(),e=t=>t.replace(/\\s([^\\s]*)$/,"\\n$1");'
        'this.src1.text=e(t[0][1]),this.src1.icon=t[0][2],this.src2.text=e(t[1][1]),this.src2.icon=t[1][2],'
        't[2]?(this.src3.show(),this.src3.text=e(t[2][1]),this.src3.icon=t[2][2],'
        'this.src3.iconFont=getIconFont(t[2][2],t[2][2]===ICON_FONT.ndi?"23px":"40px")):this.src3.hide()}',
        'sync:function(){DLZMOD_srcSync(this,SELECTED())}',
    ),
    (
        "sources: the pads' panel (Standard)",
        "case E_CH_TYPE.SAMPLE:this.preset.show(),s||(this.misc.show(),this.misc.sync());break;",
        "case E_CH_TYPE.SAMPLE:this.preset.show(),a&&(this.input2.show(),this.input2.sync()),s||(this.misc.show(),this.misc.sync());break;",
    ),
    (
        "sources: the mod's mark (Standard)",
        't.drawText(lang.CHANNEL_SOURCE,e,22,{color:a,font:o,align:"center",valign:"middle"})',
        't.drawText(lang.CHANNEL_SOURCE,e,22,{color:a,font:o,align:"center",valign:"middle"}),DLZMOD_srcMark(this,t)',
    ),
    (
        # the pads' source (-1: none), Keep Pads, their own mix-minus and trim (Mackie's trim helper, as the
        # players': stock's pads channel has neither)
        "sources: the state's keys, the pads",
        '{let e="s.";l(e),',
        '{let e="s.";t[e+"dlzmodSrc"]=-1,t[e+"dlzmodPads"]=1,t[e+"mixminus"]=0,E(e),l(e),',
    ),
    (
        "sources: mix-minus on every stereo strip and the pads",
        "haveMixMinus(){return(!LITE_MODE||this.type!==E_CH_TYPE.PLAYER||0!=this.subId)&&",
        "haveMixMinus(){return this.type===E_CH_TYPE.SAMPLE||",
    ),
    (
        # the pads' Trim on the knob next to the screen, through a stand-in (faderlink's table has no
        # s.trim): the Setup page's list and the other page's with a Trim knob (DLZMOD_srcTrimKnobs)
        "sources: the pads' trim knob",
        "SET_KNOBS(s)}initWidgets(){let t=this,e=this.xm",
        "SET_KNOBS(DLZMOD_srcTrimKnobs(s,t))}initWidgets(){let t=this,e=this.xm",
    ),
    (
        "sources: the pads' trim knob, the other list",
        's[0].control.key=e+"trim",s[0].control.color=Color.blue),SET_KNOBS(s)}setPrefix(t){this.prefix=t}',
        's[0].control.key=e+"trim",s[0].control.color=Color.blue),SET_KNOBS(DLZMOD_srcTrimKnobs(s,t))}setPrefix(t){this.prefix=t}',
    ),
    (
        "sources: the mod's mark on the pads' Mix-Minus (Standard)",
        "this.mixminus.visible&&t.drawText(lang.MIX_MINUS,26,this.mixminus.geomCenterY()-2)",
        "this.mixminus.visible&&t.drawText(lang.MIX_MINUS,26,this.mixminus.geomCenterY()-2),DLZMOD_srcPadsMark(t,this.mixminus,14)",
    ),
    (
        "sources: mix-minus greyed out on a local source",
        "isMixMinusBlocked(){let t=this.getSource(),e=[];if(this.type===E_CH_TYPE.PLAYER)if(LITE_MODE)"
        "{if(1===this.subId)e.push(0)}else switch(this.subId){case 0:case 1:e.push(0);break;case 2:e.push(1)}"
        "return!!e.includes(t)}",
        "isMixMinusBlocked(){return DLZMOD_srcBlocked(this)}",
    ),
    (
        "sources: a virtual channel's icon",
        'if(this.type===E_CH_TYPE.VIRTUAL){let t=this.getValue("src");return[$MI.usb,$MI.usb,ICON_FONT.ndi][t]||0}',
        "if(this.type===E_CH_TYPE.VIRTUAL)return DLZMOD_srcIcon(this);",
    ),
    (
        "sources: the icon and mix-minus follow the source (Standard)",
        'this.preset.icon.regKey(i+"src"),this.misc.mixminus.regKey(i+"src"),',
        'this.preset.icon.regKey(i+"src"),this.misc.mixminus.regKey(i+"src"),'
        'this.preset.icon.regKey(i+"dlzmodSrc"),this.misc.mixminus.regKey(i+"dlzmodSrc"),',
    ),
    (
        "sources: the icon and mix-minus follow the source (Pro)",
        'this.basic.icon.regKey(i+"src"),',
        'this.basic.icon.regKey(i+"src"),this.basic.icon.regKey(i+"dlzmodSrc"),this.player.mixMinus.regKey(i+"dlzmodSrc"),',
    ),
    (
        # the pad editor's swatches and the pads on the screen (B.x.n.color indexes this list)
        "pad colours: more swatches",
        PAD_COLOR_LISTS[0],
        PAD_COLOR_LISTS[0][:-1] + "".join(f',"{c[0]}"' for c in PAD_COLORS) + "]",
    ),
    (
        # stock's colour popup is 670 wide, room for 10; the channels' popup keeps its 10 and its width
        "pad colours: the colour popup as wide as its swatches",
        "void 0!==arguments[1].shift&&(this.shift=arguments[1].shift),this.initWidgets(),",
        "void 0!==arguments[1].shift&&(this.shift=arguments[1].shift),"
        "this.w=Math.max(this.w,60*this.clrs.length+70),this.initWidgets(),",
    ),
    (
        "pad colours: a dark check on a light swatch (the colour popup)",
        "onToggle:()=>this.onSelect()}))}))}close(){this.destroy()}",
        "onToggle:()=>this.onSelect()}))})),DLZMOD_padSwatches(this.bclrs)}close(){this.destroy()}",
    ),
    (
        "pad colours: a dark check on a light swatch (PopupSampleEdit)",
        "this.text=this.state?$FA.check:null}}))})),this.types=[];",
        "this.text=this.state?$FA.check:null}}))})),DLZMOD_padSwatches(this.bclrs),this.types=[];",
    ),
    (
        # stock reads a touch as pageX - offsetLeft, which ignores the canvas's centring
        # transform (and the mod's fit to a phone): from the canvas's box on the screen instead
        "phones: a touch lands where the finger is",
        "let l=n.pageX-e.offsetLeft,h=n.pageY-e.offsetTop;",
        "let[l,h]=DLZMOD_touchXY(n,e);",
    ),
    (
        # a browser gets the knob panel too, of the page it shows. Stock leaves it out (a 0-wide
        # Widget) because the panel also points the mixer's knobs (K.0-4.*) at its page; in a
        # browser the panel only shows (DLZMOD_panelShow), so its K.* writes never happen there
        "knob panel in the browser: the panel itself",
        't.panel=EXTERNAL?new Widget(t,{anchors:[null,t.topBar,0,0],w:0,debugAlias:"panel"}):new RightPanel(',
        "t.panel=new RightPanel(",
    ),
    (
        "knob panel in the browser: the pages hand it their knobs",
        "SET_KNOBS=t=>{EXTERNAL||app.panel&&app.panel.setData(t)}",
        "SET_KNOBS=t=>{app.panel&&app.panel.setData&&app.panel.setData(t)}",
    ),
    (
        "knob panel in the browser: it shows them, never sets the mixer's knobs",
        "setData(t){if(!EXTERNAL){LITE_MODE&&",
        "setData(t){if(EXTERNAL)return DLZMOD_panelShow(this,t);if(!EXTERNAL){LITE_MODE&&",
    ),
    # channel icons: Mackie's picker gets 3 rows of icons, a taller popup with the colour row moved
    # down, and More (the search) as its last button
    (
        "channel icons: a taller picker",
        'this.widgetName="PopupIconColor",this.setOverlay(!0),this.clickBlockModal=!0,this.bgColor=Color.bgPopup,this.w=780,this.h=320,',
        'this.widgetName="PopupIconColor",this.setOverlay(!0),this.clickBlockModal=!0,this.bgColor=Color.bgPopup,this.w=780,this.h=DLZMOD_iconPopupH(),',
    ),
    (
        "channel icons: more buttons, in rows",
        'e.unshift(["",""]),e.forEach(((i,s)=>{this.bIcons.push(new ToggleButton(this,{anchors:[-60*(e.length-1)/2+60*s|0,-56,null,null,!0,!0],',
        'e.unshift(["",""]),DLZMOD_iconFill(e),e.forEach(((i,s)=>{this.bIcons.push(new ToggleButton(this,{anchors:DLZMOD_iconAnchors(s),',
    ),
    (
        "channel icons: More",
        ",this.bclrs=[];let i=Color.channel;",
        ",DLZMOD_iconMore(this,e.length),this.bclrs=[];let i=Color.channel;",
    ),
    (
        "channel icons: the colour row below the icons",
        "anchors:[60*(s-i.length/2+.5)|0,80,null,null,!0,!0],size:[56,56],colors:[e||Color.bgPopup,e||Color.bgPopup],groupIndex:0==s?0:s,",
        "anchors:[60*(s-i.length/2+.5)|0,DLZMOD_iconColorY(),null,null,!0,!0],size:[56,56],colors:[e||Color.bgPopup,e||Color.bgPopup],groupIndex:0==s?0:s,",
    ),
]

SERVER_PATCHES = [
    (
        # lsblk's fstype decides INSERTED or NOTSUPPORTED; exFAT counts as a medium too. Stock mounts
        # without -t (and adds flush for vfat only), so the kernel loads exfat.ko by itself
        "media: exFAT cards count as inserted",
        'let p=B&&"vfat"==c?J.INSERTED:',
        "let p=B&&DLZMOD_mediaFs(c)?J.INSERTED:",
    ),
    (
        "media: exFAT sticks count as inserted",
        'l=I&&"vfat"==r?Z.INSERTED:',
        "l=I&&DLZMOD_mediaFs(r)?Z.INSERTED:",
    ),
    (
        "media: refuse FORMAT_SD (the SD slot holds the boot card)",
        'FORMAT_SD:async e=>!!await Se("sd")||void 0',
        'FORMAT_SD:async e=>(console.error("dlzmod: FORMAT_SD refused, the SD slot holds the boot card"),void 0)',
    ),
    (
        # ca() links a found .upd and announces FIRMWARE_FOUND; the original stays as dead code
        "firmware: never offer an update file",
        "async function ca(e,t){",
        'async function ca(e,t){console.log("dlzmod: firmware updates are disabled on the SD card")}'
        "async function dlzmod_ca_orig(e,t){",
    ),
    (
        # the save (the 3 s timer and the start's forced one): stock runs mv and sync -d unawaited and
        # lets a slow save overlap the next; DLZMOD_save runs one at a time, awaited, and logs a
        # failure. The stock body stays as dead code
        "state save: one at a time, mv and sync awaited, failures logged (DLZMOD_save)",
        'async function Et(e=!1){if(!mt&&!e)return;const t=l.createWriteStream(Pe+".tmp");',
        'async function Et(e=!1){return DLZMOD_save(e,{dirty:()=>mt,setDirty:e=>{mt=e},'
        'json:()=>JSON.stringify(dt,null,2),path:Pe,exec:Ce,create:e=>l.createWriteStream(e)})}'
        'async function dlzmod_Et_orig(e=!1){if(!mt&&!e)return;const t=l.createWriteStream(Pe+".tmp");',
    ),
    (
        # stock starts with Bluetooth off and turns it back on ~5 s after the screen's first
        # GUI_LOADED of this power-on, only then: a server.js that comes back after a crash left it off,
        # and saved that as the owner's setting
        "bluetooth: stays on when server.js comes back after a crash (DLZMOD_btAtStart)",
        'vt=dt["settings.bt.enabled"],dt["settings.bt.enabled"]=0,',
        'vt=dt["settings.bt.enabled"],dt["settings.bt.enabled"]=DLZMOD_btAtStart(vt),',
    ),
    (
        # the start function: before it looks at the samples folder and reads srv_data.json, settings
        # staged by Load Settings are put in place (DLZMOD_settingsStart: awaited, never throws; on
        # any failure stock reads its own files as always)
        "settings: the way back after a load, before stock reads its state (DLZMOD_settingsStart)",
        "try{await!(0,l.existsSync)(Ne)&&await na(),dt=t.createSrvData();",
        "try{await DLZMOD_settingsStart();await!(0,l.existsSync)(Ne)&&await na(),dt=t.createSrvData();",
    ),
    (
        "firmware: refuse FIRMWARE_UPDATE",
        "async FIRMWARE_UPDATE(){",
        'async FIRMWARE_UPDATE(){return{rootResponse:{cmd:"FIRMWARE_UPDATE_FAILED",id:0,data:""}};',
    ),
    (
        # A() (REC_START): t is the recordings folder, y the file handed to dspserver; ce() is a
        # medium's mount point ("-" when empty), C()?w:x the XS / full-size folder name. No free name:
        # no recording, but de() already made the medium writable, so it goes back read-only
        "recording: free, unique names (DLZMOD_recName)",
        'let a=await le(t,"REC_[0-9]{4}");y=t+"/REC_"+"0".repeat(4-a.toString().length)+a+".wav"',
        'let a=await DLZMOD_recName(t,[ce("sd"),ce("usb")].map((m=>m+"/"+(C()?w:x))));if(!a)return void DLZMOD_roLater();y=t+"/"+a+".wav"',
    ),
    (
        # A() (REC_START, the record key): the stock body goes on as dlzmod_A_stock, run by
        # DLZMOD_recStart after its own look at the medium; ce() gives the medium's mount point, ee is
        # stock's broadcaster. Told on screen when it refuses (dlzmod-server-recrefused.js). n: this start;
        # one that was given up while its remount hung stops here, a take may be running by now
        "recording: a refused start says why (DLZMOD_recStart)",
        'async function A(){let e=ce(O("settings.rec.toUSB")?"usb":"sd");await de(e);',
        'async function A(){return DLZMOD_recStart(dlzmod_A_stock,ce(O("settings.rec.toUSB")?"usb":"sd"),ee)}'
        'async function dlzmod_A_stock(n){let e=ce(O("settings.rec.toUSB")?"usb":"sd");await de(e);'
        'if(n&&n.gone)return void DLZMOD_roLater();',
    ),
    (
        # the record key: told when One Tap Record has no medium to start on, or a full one
        "recording: the record key with no usable medium says why (DLZMOD_recKey)",
        'HWREC(e){if(!globalThis.getDataKey("lock"))if(1==e.val)',
        'HWREC(e){DLZMOD_recKey(e,ee);if(!globalThis.getDataKey("lock"))if(1==e.val)',
    ),
    (
        # a kept sample gets RS_<n> above every RS_ in its folder (DLZMOD_sampleName). Folder
        # unreadable: not stored, the recorder set back as stock's SAMPLE_REC_RESET does (the pad keeps
        # what it had; DLZMOD_roLater, started at the stop, then sees nothing busy)
        "samples: free, unique names (DLZMOD_sampleName)",
        'for(t=t+"RS_"+(await le(t,"RS_[0-9]{4}[._]")).toString().padStart(4,"0")+".wav",',
        'let a=await DLZMOD_sampleName(t);if(!a)return globalThis.setDataKey("sample.rec.state",ze.READY),'
        'globalThis.setDataKey("sample.rec.length",0),void globalThis.setDataKey("sample.rec.file","");'
        'for(t=t+a+".wav",',
    ),
    (
        # same round trip as Mackie's firmware popup: sent when a screen has loaded, OK comes back
        "update: popup after a drop-in update (DLZMOD_updateNoteSend)",
        "async GUI_LOADED(e,t,a,i){",
        "async GUI_LOADED(e,t,a,i){DLZMOD_updateNoteSend(i);",
    ),
    (
        # each connection's send function says whether it comes from the mixer itself (127.0.0.1:
        # the device's screen); DLZMOD_net only takes changes from those (DLZMOD_isLocal). The
        # socket.io ones also say so (dlzmodSio): from the mixer itself only faderlink and dspserver
        # come that way, the screen over TCP :89, so a level there is a knob or fader.
        # Another device only when paired (stamped dlzmodPaired), else it is dropped before anything
        # of it runs. DLZMOD_ctlWatch notes when faderlink's connection ends
        "network: socket.io connections marked local or paired, others dropped",
        '};Xt(),e.on("message",(async e=>await la(e,t)))}',
        '};t.send.dlzmodLocal=DLZMOD_isLocal(e.handshake&&e.handshake.address);t.send.dlzmodSio=!0;'
        'if(!DLZMOD_remoteAdmit(e,t.send))return;DLZMOD_ctlWatch(e,t);'
        'Xt(),e.on("message",(async e=>await la(e,t)))}',
    ),
    (
        "network: TCP connections (port 89) marked local or not; a local one is the screen (#343)",
        'i=[];e.setEncoding("utf8")',
        'i=[];a.send.dlzmodLocal=DLZMOD_isLocal(e.remoteAddress),DLZMOD_screenConnect(a.send,e),e.setEncoding("utf8")',
    ),
    (
        # Mackie's file commands take paths and names from any client unchecked (notes/system.md,
        # "Access and security"; notes/mod.md). Every command passes DLZMOD_cmdAllowed first: file
        # commands only from the mixer's own screen, preset folders and names checked for everyone;
        # a refused one answers false. Before it, a button or pad from the control surface that
        # wakes the mixer, or a sleep pad, is dropped there (DLZMOD_sleepCmd)
        "files: commands checked (DLZMOD_cmdAllowed); sleep (DLZMOD_sleepCmd)",
        'let a=e.cmd;if("function"!=typeof pa[a])',
        'let a=e.cmd;if(DLZMOD_sleepCmd(e,t))return;{let r=DLZMOD_cmdAllowed(pa,a,e.args,t.send,[ce("sd"),ce("usb")]);'
        'if(r)return console.error("dlzmod: refused",a,r),void t.send({cmd:a,id:e.id,data:!1})}'
        'if("function"!=typeof pa[a])',
    ),
    (
        # what stores something (a snapshot, a preset, a renamed file) is noted while it runs: Restart Now
        # waits for it (DLZMOD_restartBusy)
        "update: no restart while a command stores something (DLZMOD_cmdNoted)",
        "s=await pa[a](i,n,e,t.send);",
        "s=await DLZMOD_cmdNoted(a,pa[a](i,n,e,t.send));",
    ),
    (
        # stock takes a list of messages and calls itself for each, outside its try: lists in lists,
        # deep enough, overflow the stack, and node 18 ends on the rejection nobody catches. One level
        # is all Mackie's clients send. The rest of a list does not run once its device is gone (forgotten,
        # Remote Control off): each command is waited for, so a long list would go on
        "hub: a list of messages, no lists in it",
        "if(Array.isArray(e))for(let a of e)await la(a,t);",
        'if(Array.isArray(e))for(let a of e){if(t.send&&t.send.dlzmodGone)break;Array.isArray(a)?DLZMOD_keyRefused("[]","a list in a list"):await la(a,t)}',
    ),
    (
        # separate track files named after their channels, once a multitrack recording ends. A rename
        # that fails (a name with a "/" typed on the mixer, a track that is not there) would end node 18
        # as an unhandled rejection; the track keeps its number then
        "recordings: a track that cannot be renamed keeps its name",
        'l.promises.rename(t+"track_"+e+".wav",t+a+".wav")',
        'l.promises.rename(t+"track_"+e+".wav",t+a+".wav").catch(e=>console.error("dlzmod: track not renamed:",e.message))',
    ),
    (
        # plain key/value messages: no prototype keys; file paths dspserver opens only from the screen.
        # A refused key is also taken out of the message: after this loop stock passes the whole
        # message on to every socket.io client, dspserver included (entries() is a copy, so deleting
        # while looping is safe). The same for a knob's stand-in key caught for a mod page.
        # Before it, a level from a channel knob or fader goes to the channel chosen for it, and
        # before that a control-surface key wakes a sleeping mixer (DLZMOD_sleepKeys: a mute, solo
        # or lock that wakes it is taken out). After both, a linked mic's level, mute and solo are
        # added for the other mic of its pair (DLZMOD_linkMirror), and a USB pair chosen for a
        # headphone swaps with the headphone that has it (DLZMOD_hpUsbSwap)
        "files: data keys checked (DLZMOD_keyAllowed)",
        "for(const[a,i]of Object.entries(e))if(null!=a){",
        "DLZMOD_sleepKeys(e,t);DLZMOD_ctlRemap(e,t);DLZMOD_linkMirror(e,t);DLZMOD_hpUsbSwap(e,t);for(const[a,i]of Object.entries(e))if(null!=a&&(DLZMOD_keyAllowed(a,i,t.send)||(delete e[a],!1))&&(!DLZMOD_knobCatch(a,i,t)||(delete e[a],!1))){",
    ),
    (
        # the pads' mute on the screen. Stock refuses s.mute from a client (its pads have no mute
        # button) but still passes the message on, so dspserver would mute the pads while the hub never
        # keeps it: lost at a restart or when dspserver reconnects, missing from snapshots. Only LR's solo
        # stays refused. (A pad's own mute action already sets s.mute through setDataKey in stock.)
        "pads: the hub keeps the pads' mute",
        'if("m.solo"!=a&&"s.mute"!=a){',
        'if("m.solo"!=a){',
    ),
    (
        # stopping the active pads keeps what was muted by hand. Stock looks the channel up in the
        # hand-muted digits with t+1, where t is a for...in key (a string): never found, so every muted
        # channel came on, mics too. Stock only uses the command in its setup wizard; OSC's
        # /pads/stop reaches it
        "pads: stopping all keeps the channels muted by hand",
        "for(const t in Ht)if(e.indexOf(t+1)<0)",
        "for(const t in Ht)if(e.indexOf(Number(t)+1)<0)",
    ),
    (
        # the LEDs under a knob or fader follow the channel chosen for it. Every way stock sends
        # keys out (a client's message passed on, setDataKey, ra) also tells DLZMOD_ctlLeds, which
        # sends faderlink alone the chosen channel's mute, solo and colour under the control's keys
        "controls: LEDs after a client's message",
        'console.error("m.solo or s.mute is not supported"),console.error(e)}t.broadcast("message",e)}',
        'console.error("m.solo or s.mute is not supported"),console.error(e)}t.broadcast("message",e),DLZMOD_ctlLeds(e,t)}',
    ),
    (
        "controls: LEDs after setDataKey",
        "ct.send({[e]:t}),bt(0,{[e]:t}),a&&(mt=!0)}",
        "ct.send({[e]:t}),bt(0,{[e]:t}),a&&(mt=!0),DLZMOD_ctlLeds({[e]:t})}",
    ),
    (
        "controls: LEDs after ra",
        'function ra(e){ct&&ct.emit("message",e),bt(0,e)}',
        'function ra(e){ct&&ct.emit("message",e),bt(0,e),DLZMOD_ctlLeds(e)}',
    ),
    (
        # stock builds a shell line from file names on the card or stick: a name with ; would run
        "files: wavfinalizer without a shell",
        'try{await b("wavfinalizer "+t+"/"+e+" "+t+"/"+a)}',
        'try{await DLZMOD_wavfinalize(t+"/"+e,t+"/"+a)}',
    ),
    # stock remounts a medium read-write to record, rename, delete or finish half-written
    # recordings at the start, but never back read-only (fe() only logs it), so a card with a
    # recordings folder stays writable until switched off. DLZMOD_roLater does the remount once
    # nothing writes; every remount runs through one queue (DLZMOD_rw), so the last one asked wins
    (
        # de(): read-write "permanently" (recording, sample recorder, the start's finalizer)
        "media: read-write remounts queued (recording)",
        'v("Changing  mount "+e+" to  RW (Perm)"),await R("mount -o remount,rw "+e)',
        'v("Changing  mount "+e+" to  RW (Perm)"),await DLZMOD_rw((()=>R("mount -o remount,rw "+e)))',
    ),
    (
        # me(): read-write for 60 s around a rename or delete. Stock skips the remount while its own
        # flag says the medium is writable; that flag knows nothing of DLZMOD_roLater, so always remount
        # (each rename or delete then has its own 60 s timer: a few DLZMOD_roLater(0) calls, harmless).
        # Stock runs the remount in an async function nobody awaits and goes on after a fixed 500 ms:
        # a failed remount (rejected) would end node 18 as an unhandled rejection, and a remount still
        # waiting in the queue would leave the delete or rename on a read-only medium. Here a failed
        # remount is logged, and me() waits for the remount (w) before its 500 ms
        "media: read-write remounts queued, every time, awaited (rename, delete)",
        "async function me(e){(e==q&&0==H||e==M&&0==W)&&(!async function(e){H=e==q?1:H,W=e==M?1:W,"
        'v("Changing  mount "+e+" to  RW (TEMP)"),await R("mount -o remount,rw "+e),await ae(6e4),'
        "e==q&&2==H||e==M&&2==W||e==q&&0==H||e==M&&0==W||await fe(e)}(e),await ae(500))}",
        "async function me(e){let w;(!async function(e){H=e==q?1:H,W=e==M?1:W,"
        'v("Changing  mount "+e+" to  RW (TEMP)"),await(w=DLZMOD_rw((()=>R("mount -o remount,rw "+e)))'
        '.catch((t=>console.error("dlzmod: read-write remount:",t.message)))),await ae(6e4),'
        "e==q&&2==H||e==M&&2==W||e==q&&0==H||e==M&&0==W||await fe(e)}(e),await w,await ae(500))}",
    ),
    (
        # fe(): the end of a rename/delete's 60 s and of the start's finalizer
        "media: back to read-only for real (DLZMOD_roLater)",
        'v("Changing  mount "+e+" back to  RO1"),v("DONE RO")',
        'v("Changing  mount "+e+" back to  RO1"),DLZMOD_roLater(0),v("DONE RO")',
    ),
    (
        # P(): every end of a recording (stop, a full or removed medium): the file lists of every
        # client again, once the recording has its final name (DLZMOD_dirsChanged; ee = stock's
        # broadcaster, the one its own UPDATE_DIRS goes through)
        "media: read-only after a recording (DLZMOD_roLater), file lists again",
        'async function P(){T("recState",k.READY),await S(50),T("recFile",""),T("hw_rec",0),await S(500)}',
        'async function P(){T("recState",k.READY),await S(50),T("recFile",""),T("hw_rec",0),await S(500),DLZMOD_roLater(),'
        "DLZMOD_dirsChanged(ee,3e3)}",
    ),
    (
        # after a delete or a rename every client's file list again (stock refreshes only the
        # list of the one that asked)
        "media: file lists again after a delete",
        "async MEDIA_DELETE(e){let t=await he(e.path);return t&&kt(e.bankKey),t}",
        "async MEDIA_DELETE(e){let t=await he(e.path);return t&&(kt(e.bankKey),DLZMOD_dirsChanged(ee)),t}",
    ),
    (
        "media: file lists again after a rename",
        "}(e.path,e.newName);return t&&kt(e.bankKey),t}",
        "}(e.path,e.newName);return t&&(kt(e.bankKey),DLZMOD_dirsChanged(ee)),t}",
    ),
    # MEDIA_DIR looks at every file and answers with names only: the sizes kept (a folder's from
    # stock's own walk through it), and sizes and dates with the answer (DLZMOD_mediaInfo)
    (
        "media: file sizes kept (the walk through a folder)",
        "n={name:i,path:t,isdir:!1};",
        "n={name:i,path:t,isdir:!1,size:e.size};",
    ),
    (
        "media: a folder's size",
        'if((await xe(a)).length){let i={name:t+"\\\\",path:a,isdir:!0,time:e.mtime}',
        'let r=await xe(a);if(r.length){let i={name:t+"\\\\",path:a,isdir:!0,time:e.mtime,size:DLZMOD_mediaSum(r)}',
    ),
    (
        "media: a file's size",
        "let i={name:t,path:a,isdir:!1,time:e.mtime}",
        "let i={name:t,path:a,isdir:!1,time:e.mtime,size:e.size}",
    ),
    (
        "media: sizes and dates of the list (DLZMOD_mediaNames)",
        "}catch(e){}}return[...n.sort(",
        "}catch(e){}}return DLZMOD_mediaNames([...n,...s],[...n.sort(",
    ),
    (
        "media: sizes and dates in the answer (DLZMOD_mediaAnswer)",
        ".map((({name:e})=>e))]}(t,a);return null==i?{path:t,list:null}:(ht=i,{path:t,list:ht})}",
        ".map((({name:e})=>e))])}(t,a);return null==i?{path:t,list:null}:(ht=i,DLZMOD_mediaAnswer({path:t,list:ht}))}",
    ),
    (
        # the sample recorder stops into its keep/discard question; DLZMOD_roLater waits for the answer
        "media: read-only after the sample recorder (DLZMOD_roLater)",
        'async SAMPLE_REC_STOP(e){globalThis.setDataKey("sample.rec.state",ze.DECISION)}',
        'async SAMPLE_REC_STOP(e){globalThis.setDataKey("sample.rec.state",ze.DECISION),DLZMOD_roLater()}',
    ),
    (
        # /srv is served as it is: the originals patch.py and apply-mod.sh keep there stay private;
        # the mod's own tab icon in place of favicon.ico (DLZMOD_tabIcon)
        "files: kept originals not served (DLZMOD_noOrig)",
        'a=e();return a.get("/app.js",',
        # other devices only with "Control from other devices" on and paired, and then only the
        # UI's own files (not srv_data.json or the presets), then the recordings, read only
        # (DLZMOD_recHttp); ce() is a medium's mount point, "-" when empty. A mod update sent
        # to the SD card's dlzmod-update/ (DLZMOD_updateUpload). The boot log copied to the SD
        # card once a start has finished (DLZMOD_bootlogCopy; this setup runs once, at the start).
        # The check for a new release by itself, and where Download Update puts it
        # (DLZMOD_releaseWatch), and the USB drive From USB Drive copies from
        'a=e();a.use(DLZMOD_noOrig);a.use(DLZMOD_tabIcon);a.use(DLZMOD_remoteHttp);'
        'a.use(DLZMOD_recHttp((()=>[ce("sd"),ce("usb")])));a.use(DLZMOD_updateUpload((()=>ce("sd"))));'
        'DLZMOD_bootlogCopy((()=>ce("sd")));DLZMOD_releaseWatch((()=>ce("sd")),6e4,(()=>ce("usb")));DLZMOD_sleepStart();'
        'return a.get("/app.js",',
    ),
    (
        # the socket.io handshake of another device needs the pairing cookie and the mixer's
        # own page as its origin (DLZMOD_allowRequest)
        "network: socket.io handshakes from other devices only when paired",
        "ct=new r(rt,{cookie:!1,allowEIO3:!0})",
        "ct=new r(rt,{cookie:!1,allowEIO3:!0,allowRequest:DLZMOD_allowRequest})",
    ),
    (
        # port 89 is the screen's connection only: loopback, IPv4 and IPv6 (DLZMOD_listen89). Then OSC,
        # when the owner turned it on: la() takes a client's message, ct and bt are the browsers' and the
        # screen's side of a broadcast, t.VtoMix is Mackie's fader law
        "network: port 89 on loopback only",
        "pt&&pt.listen(89);",
        "pt&&DLZMOD_listen89(pt,da);DLZMOD_oscStart(la,((e,a)=>{ct&&ct.emit(e,a),bt(0,a)}),t.VtoMix);",
    ),
    (
        # About's "Device IP Address" (polled every 5 s): Ethernet first as stock, else the Wi-Fi stick
        "network: About shows the Wi-Fi address when there is no Ethernet one",
        """Ce("ip addr show eth0 | grep -Pom 1 '[0-9.]{7,15}/'")""",
        """Ce("{ ip addr show eth0; ip addr show wlan0; } 2>/dev/null | grep -Pom 1 '[0-9.]{7,15}/'")""",
    ),
    (
        "update: the popup's OK (DLZMOD_UPDATE_NOTE_OK); Install (DLZMOD_UPDATE_APPROVE); Go Back (DLZMOD_UPDATE_REVERT); Backup (DLZMOD_BACKUP); the network commands (DLZMOD_NET); Bluetooth name (DLZMOD_BT_NAME)",
        "async FIRMWARE_UPDATE_SUCCESS_OK(){",
        "DLZMOD_UPDATE_NOTE_OK(){DLZMOD_updateNoteSeen()},"
        # the welcome closed, from the mixer's own screen only (DLZMOD_SCREEN_ONLY)
        "DLZMOD_WELCOME_SEEN(){DLZMOD_welcomeSeen()},"
        # Install for the update waiting on the card, from the mixer's own screen only (i = its send)
        "DLZMOD_UPDATE_APPROVE(e,t,a,i){DLZMOD_updateApprove(e,i)},"
        # Restart Now for the update approved there, the same way; Et: the state save. Not awaited
        "DLZMOD_UPDATE_RESTART(e,t,a,i){DLZMOD_updateRestart(e,i,{save:()=>Et(!0)})},"
        # Go Back to the version before the last update, the same way (i = its send)
        "DLZMOD_UPDATE_REVERT(e,t,a,i){DLZMOD_updateRevert(e,i)},"
        # Load on the settings question, from the mixer's own screen only (i = its send)
        # (dt: all values, yt: the mute buttons and held pads from a state, Qt: a pad's colour and light,
        # Et: the state save)
        'DLZMOD_SETTINGS_LOAD(e,t,a,i){DLZMOD_settingsLoad(e,i,(()=>ce("sd")),{bus:ee,live:{state:()=>dt,seed:yt,pad:Qt,save:()=>Et(!0)}})},'
        # Save Settings, Load Settings (the list, the picked file) and Save Logs, from the mixer's own
        # screen only (DLZMOD_SCREEN_ONLY); not awaited, a large file takes a while
        'DLZMOD_FILES(e,t,a,i){DLZMOD_files(e,i,(()=>[ce("sd"),ce("usb")]))},'
        # the installer's backup on the card: its state (anyone), Delete Backup (the mixer's own
        # screen only, DLZMOD_SCREEN_ONLY); ce("sd") is DLZDATA's mount point
        'DLZMOD_BACKUP(e,t,a,i){DLZMOD_backup(e,i,(()=>ce("sd")))},'
        'DLZMOD_BACKUP_DELETE(e,t,a,i){DLZMOD_backupDelete(e,i,(()=>ce("sd")))},'
        # the network commands (Wi-Fi, SSH): answers go to this screen only (i = its send); not awaited,
        # so a 45 s Wi-Fi connect does not hold up the screen's other commands
        "DLZMOD_NET(e,t,a,i){DLZMOD_net(e,i)},"
        # the Bluetooth name on Mackie's Bluetooth panel: its state (anyone), a new name (the
        # mixer's own screen and paired devices, DLZMOD_PAIRED_TOO); answers to the sender only (i), and
        # every client hears that there is a new one (ee = stock's broadcaster)
        "DLZMOD_BT_NAME(e,t,a,i){DLZMOD_btName(e,i)},"
        "DLZMOD_BT_NAME_SET(e,t,a,i){DLZMOD_btNameSet(e,i,void 0,ee)},"
        # Network / Time: the time zone; answers to the sender only (i), changes from the screen and
        # paired devices (DLZMOD_time)
        "DLZMOD_TIME(e,t,a,i){DLZMOD_time(e,i)},"
        # Check for Updates / Download Update on the Modded tab, from the screen and paired
        # devices (DLZMOD_release); not awaited, a download takes a while
        "DLZMOD_RELEASE(e,t,a,i){DLZMOD_release(e,i)},"
        # the picker's More asks for the icons' names, from any client; answers to the sender only (i)
        "DLZMOD_ICONS(e,t,a,i){DLZMOD_icons(e,i)},"
        # Sleep Now and Wake Up, from the screen and paired devices (i); the screen's touches for the idle timer
        "DLZMOD_SLEEP(e,t,a,i){DLZMOD_sleepCommand(e,i)},"
        "async FIRMWARE_UPDATE_SUCCESS_OK(){",
    ),
    # the fourth EQ band: its keys, with their conversions, in the two copies of Mackie's state
    # defaults: flat, at 10 kHz. srv_data.json is merged over them, so a mixer that has run before
    # gets them too, and the graph's bindings have their values from the start
    (
        "eq, four bands: the defaults' frequencies",
        ",O=[200,1e3,5e3]",
        ",O=[200,1e3,5e3,1e4]",
    ),
    (
        "eq, four bands: the defaults' frequencies, second copy",
        ",l=[200,1e3,5e3]",
        ",l=[200,1e3,5e3,1e4]",
    ),
    (
        "eq, four bands: the state's keys",
        'for(let i=0;i<3;i++){let n=`${t}${a}b${i+1}`;e[n+".bypass"]=0,e[n+".type"]="bell",l(n+".freq"',
        'for(let i=0;i<4;i++){let n=`${t}${a}b${i+1}`;e[n+".bypass"]=0,e[n+".type"]="bell",l(n+".freq"',
    ),
    (
        "eq, four bands: the state's keys, second copy",
        'for(let i=0;i<3;i++){let n=`${t}${a}b${i+1}`;e[n+".bypass"]=0,e[n+".type"]="bell",w(n+".freq"',
        'for(let i=0;i<4;i++){let n=`${t}${a}b${i+1}`;e[n+".bypass"]=0,e[n+".type"]="bell",w(n+".freq"',
    ),
    (
        # the state is copied into a new snapshot: without the mod's keys that are no settings (asleep or not)
        "snapshots: saved without what goes on at the moment (DLZMOD_snapMoment)",
        "let t=Object.assign({},dt);",
        "let t=Object.assign({},dt);DLZMOD_snapMoment(t);",
    ),
    (
        # a snapshot saved with three bands: its keys are set one by one, so band 4 would stay as it is
        "eq, four bands: an old snapshot leaves the band flat",
        "return v(`*** EMPTY SNAPSHOT: ${e}`),{};for(const[e,a]of Object.entries(t))",
        "return v(`*** EMPTY SNAPSHOT: ${e}`),{};DLZMOD_snapEq(t);DLZMOD_linkSnap(t);DLZMOD_hpUsbSnap(t);for(const[e,a]of Object.entries(t))",
    ),
    # Hear Solo and the USB pair per headphone (a.N.dlzmodSolo, a.N.dlzmodUsb): in the two copies of
    # Mackie's state defaults, solo on for headphone 1 only (as stock), headphone N on pair N.
    # srv_data.json is merged over them, so the graph's headphone sources and computer sends, which
    # read the keys, have their values from the start (a binding with a key not set would never apply)
    (
        "headphones: the state's Hear Solo and USB pair",
        'e[a+"send2ndi"]=0}for(let t=0;t<s.fx;t++)',
        'e[a+"send2ndi"]=0,e[a+"dlzmodSolo"]=0===t?1:0,e[a+"dlzmodUsb"]=t}for(let t=0;t<s.fx;t++)',
    ),
    (
        "headphones: the state's Hear Solo and USB pair, second copy",
        'e[a+"send2ndi"]=0}for(let t=0;t<n.fx;t++)',
        'e[a+"send2ndi"]=0,e[a+"dlzmodSolo"]=0===t?1:0,e[a+"dlzmodUsb"]=t}for(let t=0;t<n.fx;t++)',
    ),
    (
        # right after srv_data.json is merged over the defaults, before anything reads the state
        "headphones: the saved USB pairs one per headphone (DLZMOD_hpUsbStart)",
        "Object.assign(dt,a),dt.version=e",
        "Object.assign(dt,a),DLZMOD_hpUsbStart(dt),dt.version=e",
    ),
    # the ducking settings (dlzmod.duck.*, DLZMOD_duckDefaults) in the two copies of Mackie's
    # defaults, next to settings.rec.autoDucking: global settings like it, so the graph's ducking
    # blocks, which read them, have their values from the start, and snapshots leave them out
    (
        "ducking: its settings in the state",
        'e["settings.rec.autoDucking"]=0,',
        'e["settings.rec.autoDucking"]=0,DLZMOD_duckDefaults(e),',
        2,
    ),
    (
        # next to a mic's own keys in the two copies of Mackie's defaults: channel state, so
        # snapshots hold it (the keys next to settings.* are left out of them)
        "link: its keys in the state",
        'e[t+"dyncond"]=0}',
        'e[t+"dyncond"]=0,DLZMOD_linkDefaults(e)}',
        2,
    ),
    (
        "link: a pad that mutes one mic of a linked pair mutes both",
        'let e=globalThis.getDataKey(a+"ctrl.mute.sources");Wt[a]=e;',
        'let e=DLZMOD_linkPadMute(globalThis.getDataKey(a+"ctrl.mute.sources"));Wt[a]=e;',
    ),
    # a stereo strip's own source (<strip>.dlzmodSrc, the graph's DLZMOD_src; -1: as Mackie's src
    # says) in the two copies of Mackie's channel defaults, players and virtual channels: a graph
    # binding with a key not set never applies, and -1 keeps a mixer that has run before on its sources
    (
        "sources: the state's key, players",
        'e[a+"src"]=0,e[a+"mixminus"]=0,',
        'e[a+"src"]=0,e[a+"mixminus"]=0,e[a+"dlzmodSrc"]=-1,',
        2,
    ),
    (
        "sources: the state's key, virtual channels",
        'e[a+"src"]=[0,1][t]||0,e[a+"mixminus"]=0,',
        'e[a+"src"]=[0,1][t]||0,e[a+"mixminus"]=0,e[a+"dlzmodSrc"]=-1,',
        2,
    ),
    (
        # the pads' source (-1: none), Keep Pads, their own mix-minus and trim (Mackie's trim helper, as
        # the players'; stock's pads channel has neither)
        "sources: the state's keys, the pads",
        '{let t="s.";m(t),',
        '{let t="s.";e[t+"dlzmodSrc"]=-1,e[t+"dlzmodPads"]=1,e[t+"mixminus"]=0,v(t),m(t),',
    ),
    (
        "sources: the state's keys, the pads, second copy",
        '{let t="s.";ae(t),',
        '{let t="s.";e[t+"dlzmodSrc"]=-1,e[t+"dlzmodPads"]=1,e[t+"mixminus"]=0,ne(t),ae(t),',
    ),
    (
        # the lit pads' colours (E_SAMPLE_COLORS, in both copies of the state's code); the
        # channels index it 1-10 and keep their 10
        "pad colours: lit",
        PAD_COLOR_LISTS[1],
        PAD_COLOR_LISTS[1][:-1] + "".join(f',"{c[1]}"' for c in PAD_COLORS) + "]",
        2,
    ),
    (
        "pad colours: at rest",
        PAD_COLOR_LISTS[2],
        PAD_COLOR_LISTS[2][:-1] + "".join(f',"{c[2]}"' for c in PAD_COLORS) + "]",
        2,
    ),
]

# the sound behind the EQ curve (graph-mod/dlzmod-graph.js): its meters, its buffer cleared at
# the start of each cycle, and a tap right after each channel's EQ (after Mackie's "dynin" meter, on
# the buffer(s) that meter reads). Then the master's gate (Mackie's own block) and the limiter on the
# main out. Both models; only the XS has virtual channels (below)
GRAPH_SPECTRUM_PATCHES = [
    (
        "eq spectrum, limiter: their meters as the VU groups dlzmod.rta and dlzmod.lim",
        "configureVU({\n",
        "configureVU({\n    'dlzmod.rta': DLZMOD_rtaMeters(),\n    'dlzmod.lim': DLZMOD_limMeters(),\n",
    ),
    (
        # the master's gate: Mackie's own block, commented out in the graph (its keys m.gate.*
        # are in every state: Mackie's defaults have the gate off)
        "master gate: Mackie's block switched on (its start)",
        "\n/*\n    masterL,\n    {\n        type: 'Gate',\n",
        "\n    masterL,\n    {\n        type: 'Gate',\n",
    ),
    (
        "master gate: Mackie's block switched on (its end)",
        "        vu: `vuMasterGate`,\n        right: masterR,\n    },\n*/\n",
        "        vu: `vuMasterGate`,\n        right: masterR,\n    },\n",
    ),
    (
        # the limiter on the main out, right after the mix is copied into the master out
        "limiter: on the master out",
        "    masterOuts[1], {type: 'CopyFrom', src: masterR},\n",
        "    masterOuts[1], {type: 'CopyFrom', src: masterR},\n    DLZMOD_limiter(masterOuts),\n",
    ),
    (
        "eq spectrum: its buffer cleared each cycle",
        "    {type: 'Clear', buf: masterL}, {type: 'Clear', buf: masterR},\n",
        "    {type: 'Clear', buf: DLZMOD_rtaBuf()},\n"
        "    {type: 'Clear', buf: masterL}, {type: 'Clear', buf: masterR},\n",
    ),
    (
        "eq spectrum: mics",
        "        {type: 'MaxMeter', vu: `vuInDynIn${i}`, threshold: VU_THRESHOLD},\n",
        "        {type: 'MaxMeter', vu: `vuInDynIn${i}`, threshold: VU_THRESHOLD},\n"
        "        DLZMOD_rtaTap(DLZMOD_rtaMicCode(i), [workBuf]),\n",
    ),
    (
        "eq spectrum: samples",
        "    workBufR, {type: 'MaxMeter', vu: `vuSmpDynIn`, threshold: VU_THRESHOLD},\n",
        "    workBufR, {type: 'MaxMeter', vu: `vuSmpDynIn`, threshold: VU_THRESHOLD},\n"
        "    DLZMOD_rtaTap(7, [workBuf, workBufR]),\n",
    ),
    (
        "eq spectrum: players",
        "        workBufR, {type: 'MaxMeter', vu: `vuPlDynIn${i}`, threshold: VU_THRESHOLD},\n",
        "        workBufR, {type: 'MaxMeter', vu: `vuPlDynIn${i}`, threshold: VU_THRESHOLD},\n"
        "        DLZMOD_rtaTap(DLZMOD_rtaPlayerCode(i), [workBuf, workBufR]),\n",
    ),
    (
        "eq spectrum: master",
        "    masterR, {type: 'MaxMeter', vu: `vuMasterDynIn`, threshold: VU_THRESHOLD},\n",
        "    masterR, {type: 'MaxMeter', vu: `vuMasterDynIn`, threshold: VU_THRESHOLD},\n"
        "    DLZMOD_rtaTap(8, [masterL, masterR]),\n",
    ),
    (
        # after everything of Mackie's, right before the file compiles its graph
        "eq spectrum: the analyser",
        "\ncompileGraph(graph)\n",
        "\ngraph.push(DLZMOD_rtaAnalyser())\n\ncompileGraph(graph)\n",
    ),
    (
        # the media player's and NDI's buffers copied at the end of each cycle, for a strip that
        # reads them before they are filled (DLZMOD_srcHold)
        "sources: the media player and NDI held for the next cycle",
        "\ngraph.push(DLZMOD_rtaAnalyser())\n",
        "\ngraph.push(DLZMOD_srcHold())\ngraph.push(DLZMOD_rtaAnalyser())\n",
    ),
]

GRAPH_ROBOT_PATCHES = [
    # Robot voice on the pads: the UI and the server already have the Robot choice (mode 2, the size
    # as a pitch), only the graph did nothing for it but shift the pitch. The mod's comb filter
    # (DLZMOD_robotVoice) goes right after Mackie's voice effect, before the telephone, in the same
    # mic loop of both graphs
    (
        "robot voice: the comb filter after Mackie's voice effect",
        "        //Telphone FX on Ch from Smart Pads\n",
        "        DLZMOD_robotVoice(i),\n\n        //Telphone FX on Ch from Smart Pads\n",
    ),
]

GRAPH_HEADPHONE_PATCHES = [
    # the headphones (the same loop in both models' graphs): solo replaces a headphone's sound
    # when its Hear Solo is on (a.N.dlzmodSolo, server patches; stock: headphone 1 only), and its
    # computer send goes to the USB pair chosen for it (a.N.dlzmodUsb, DLZMOD_hpUsbOut; stock: all on
    # USB 3/4), followed live as stock's own condition there. Each anchor once for the left and once
    # for the right
    (
        "headphones: solo where Hear Solo is on",
        "(((${i} == 0) && ((${sumSoloDeps}) > 0)) ? solo",
        "((@a.${i}.dlzmodSolo && ((${sumSoloDeps}) > 0)) ? solo",
        2,
    ),
    (
        "headphones: the computer send, left",
        "!@settings.rec.toComputer? usbOuts[2] : temp`",
        "!@settings.rec.toComputer? usbOuts[DLZMOD_hpUsbOut(${i}, 0, @a.${i}.dlzmodUsb)] : temp`",
    ),
    (
        "headphones: the computer send, right",
        "!@settings.rec.toComputer? usbOuts[3] : temp`",
        "!@settings.rec.toComputer? usbOuts[DLZMOD_hpUsbOut(${i}, 1, @a.${i}.dlzmodUsb)] : temp`",
    ),
]

GRAPH_DUCK_PATCHES = [
    # ducking (graph-mod/dlzmod-graph.js; the same mic loop and samples strip in both models'
    # graphs): the trigger mics mixed into the mod's buffer, where stock's one AutoDuckSource sat (on
    # mic 1), one AutoDuckSource on that buffer after the mics, and every AutoDuck on the settings
    (
        "ducking: the trigger buffer cleared each cycle",
        "    {type: 'Clear', buf: masterL}, {type: 'Clear', buf: masterR},\n",
        "    {type: 'Clear', buf: DLZMOD_duckBuf()},\n"
        "    {type: 'Clear', buf: masterL}, {type: 'Clear', buf: masterR},\n",
    ),
    (
        "ducking: the mics into the trigger buffer",
        "        {\n"
        "            type: 'AutoDuckSource',\n"
        "            enable: `(${i} === 0) && @autoDucking`,\n"
        "            threshold: -25,\n"
        "        },\n",
        "        DLZMOD_duckTap(i),\n",
    ),
    (
        "ducking: the mics ducked",
        "        {\n"
        "            type: 'AutoDuck',\n"
        "            enable: `(${i} > 0) && @autoDucking`,\n"
        "            atten: -15,\n"
        "            attack: 500,\n"
        "            release: 500,\n"
        "            hold: 250,\n"
        "        },\n",
        "        DLZMOD_duck('i.' + i, [500, 500, 250], i),\n",
    ),
    (
        # after the mic loop, before the strips it ducks
        "ducking: the trigger",
        "                destL: auxL[auxIdx], destR: auxR[auxIdx]\n"
        "            },\n"
        "        ])\n"
        "    }\n"
        "}\n",
        "                destL: auxL[auxIdx], destR: auxR[auxIdx]\n"
        "            },\n"
        "        ])\n"
        "    }\n"
        "}\n"
        "\n"
        "graph.push(DLZMOD_duckSource())\n",
    ),
    (
        "ducking: the samples ducked",
        "    workBuf, {type: 'AutoDuck', enable: `@autoDucking`, atten: -15},\n"
        "    workBufR, {type: 'AutoDuck', enable: `@autoDucking`, atten: -15},\n",
        "    workBuf, DLZMOD_duck('s', [1000, 1000, 1000]),\n"
        "    workBufR, DLZMOD_duck('s', [1000, 1000, 1000]),\n",
    ),
]


# a stereo strip in a loop (players, virtual channels): its two AutoDucks, found by the NDI output
# right above them (mtk[first + (i * 2)]), on the strip's keys (prefix 'p' or 'v')
def graph_duck_strip(what, first, prefix):
    return (
        what,
        f"            right: mtk[{first} + (i * 2)],\n"
        "        },\n"
        "\n"
        "        workBuf, {type: 'AutoDuck', enable: `@autoDucking`, atten: -15},\n"
        "        workBufR, {type: 'AutoDuck', enable: `@autoDucking`, atten: -15},\n",
        f"            right: mtk[{first} + (i * 2)],\n"
        "        },\n"
        "\n"
        f"        workBuf, DLZMOD_duck('{prefix}.' + i, [1000, 1000, 1000]),\n"
        f"        workBufR, DLZMOD_duck('{prefix}.' + i, [1000, 1000, 1000]),\n",
    )


# any source on any stereo strip (graph-mod/dlzmod-graph.js DLZMOD_src*): the strip's input,
# Mackie's global mix-minus flags, the NDI receiver's enable and every send's mute, rewritten on the
# kind of the strip's source (pool id from <strip>.dlzmodSrc, else Mackie's src). Each model's own
# expressions, so two lists; L and R (and reverb/delay) share one anchor, with its count
def graph_src_mute(what, kind, virt, stock, times):
    args = f"'{kind}', {virt}, i" + (", auxIdx" if kind == "aux" else "")
    return (what, f"mute: `{stock}`", f"mute: DLZMOD_muteExpr({args})", times)


# the pads' source (DLZMOD_padSrc), mixed in right after the pads, and its level after the trim as
# the VU group smp.gain (stock's pads have none); the same lines in both models' graphs
GRAPH_PAD_METER_PATCH = (
    "sources: the pads' source meter",
    "    'smp.pre': [ 'vuSmpPreL', 'vuSmpPreR' ],\n",
    "    'smp.pre': [ 'vuSmpPreL', 'vuSmpPreR' ],\n    'smp.gain': DLZMOD_padSrcMeters(),\n",
)

# the pads' track with "record unprocessed": the channel with its source (DLZMOD_padRawBufs)
GRAPH_PAD_RAW_PATCHES = [
    (f"sources: the pads' unprocessed recording, {side}",
     f"src: `@settings.rec.bypassProc ? sample{s} :",
     f"src: `@settings.rec.bypassProc ? DLZMOD_padRawBufs()[{n}] :")
    for n, (side, s) in enumerate((("left", "L"), ("right", "R")))
]

GRAPH_PAD_SRC_PATCH = (
    "sources: the pads' source",
    "        {type: 'CopyFrom', src: `sample${ch}`},\n",
    "        {type: 'CopyFrom', src: `sample${ch}`},\n"
    "        DLZMOD_padSrc(ch),\n",
)

# the pads channel's sends by its source's kind (DLZMOD_padMuteExpr); the same lines in both graphs
GRAPH_PAD_MUTE_PATCHES = [GRAPH_PAD_SRC_PATCH, GRAPH_PAD_METER_PATCH] + GRAPH_PAD_RAW_PATCHES + [
    (f"sources: the pads' {name}, {side}",
     f"linMul: `{side}ForPan(@s.pan)`, mute: `@ctrl.intercom.{k}.{k}.enable`",
     f"linMul: `{side}ForPan(@s.pan)`, mute: DLZMOD_padMuteExpr('{k}')")
    for k, name in (("b", "Bluetooth out"), ("u", "USB out"), ("n", "NDI out")) for side in ("left", "right")
] + [
    (f"sources: the pads' main mix, {side}",
     f"linMul: `{side}ForPan(@s.pan)`, dest: master{side[0].upper()}}}",
     f"linMul: `{side}ForPan(@s.pan)`, mute: DLZMOD_padMuteExpr('m'), dest: master{side[0].upper()}}}")
    for side in ("left", "right")
] + [
    (f"sources: the pads' {name}, {side}",
     f"gain: `@s.fx.{fx}.value`, linMul: `{side}ForPan(@s.pan)`, dest: {name}{side[0].upper()}}}",
     f"gain: `@s.fx.{fx}.value`, linMul: `{side}ForPan(@s.pan)`, mute: DLZMOD_padMuteExpr('fx'), dest: {name}{side[0].upper()}}}")
    for fx, name in (("1", "reverb"), ("0", "delay")) for side in ("left", "right")
] + [
    ("sources: the pads' headphone mixes",
     "mute: `@ctrl.intercom.${auxIdx+1}.${auxIdx+1}.enable ? 1 : (@a.${auxIdx}.auxMixMode != 0 && @s.aux.${auxIdx}.mute)`",
     "mute: DLZMOD_padMuteExpr('aux', auxIdx)", 2),
]

GRAPH_SRC_PATCHES = GRAPH_PAD_MUTE_PATCHES + [
    ("sources: the players' input",
     "src: `(${i} == 1 && @p.${i}.src == 1 && @btStatus == 0) ? zero : playerSource${ch}(${i}, @p.${i}.src)`",
     "src: DLZMOD_srcBufExpr(0, i, ch)"),
    ("sources: the virtual channels' input",
     "src: `virtualSource${ch}(${i}, @v.${i}.src)`",
     "src: DLZMOD_srcBufExpr(1, i, ch)"),
    ("sources: the Bluetooth mix-minus",
     "let btMixMinus = '(@p.1.src == 1 && @p.1.mixminus)'",
     "let btMixMinus = DLZMOD_mixMinusExpr('b')"),
    ("sources: the USB mix-minus",
     "let usbMixMinus = '(@v.0.src != 2 && @v.0.mixminus) || (@v.1.src != 2 && @v.1.mixminus)'",
     "let usbMixMinus = DLZMOD_mixMinusExpr('u')"),
    ("sources: the NDI mix-minus",
     "let ndiMixMinus = '(@v.0.src == 2 && @v.0.mixminus) || (@v.1.src == 2 && @v.1.mixminus)'",
     "let ndiMixMinus = DLZMOD_mixMinusExpr('n')"),
    ("sources: the NDI receiver",
     "enable: `@v.0.src == 2 || @v.1.src == 2`",
     "enable: DLZMOD_srcAnyExpr('n')"),
    graph_src_mute("sources: players, the Bluetooth out", "b", 0,
                   "@ctrl.intercom.b.b.enable ? (${i} == 1 ? (@p.1.src == 1 ? @p.1.mixminus : 1) : 1) : (${i} == 1 && ${btMixMinus})", 2),
    graph_src_mute("sources: players, the USB out", "u", 0,
                   "@ctrl.intercom.u.u.enable ? (${i} == 1 ? (@p.1.src == 1 ? !@ctrl.intercom.u.b.enable : 1) : 1) : 0", 2),
    graph_src_mute("sources: players, the NDI out", "n", 0,
                   "@ctrl.intercom.n.n.enable ? (${i} == 1 ? (@p.1.src == 1 ? !@ctrl.intercom.n.b.enable : 1) : 1) : 0", 2),
    graph_src_mute("sources: players, the main mix", "m", 0,
                   "${i} == 1 ? (@p.1.src == 1 && @ctrl.intercom.b.b.enable) : 0", 2),
    graph_src_mute("sources: players, reverb and delay", "fx", 0,
                   "${i} == 1 ? (@p.1.src == 1 && (@ctrl.intercom.b.b.enable || @p.1.mixminus)) : 0", 4),
    graph_src_mute("sources: players, the headphones", "aux", 0,
                   "@ctrl.intercom.${auxIdx+1}.${auxIdx+1}.enable ? (${i} == 1 ? (@p.1.src == 1 ? !@ctrl.intercom.${auxIdx+1}.b.enable : 1) : 1)"
                   " : (@a.${auxIdx}.auxMixMode != 0 && @p.${i}.aux.${auxIdx}.mute)", 2),
    graph_src_mute("sources: virtual channels, the Bluetooth out", "b", 1,
                   "@ctrl.intercom.b.b.enable ? (@v.${i}.src == 2 ? !@ctrl.intercom.b.n.enable : !@ctrl.intercom.b.u.enable) : 0", 2),
    graph_src_mute("sources: virtual channels, the USB out", "u", 1,
                   "@ctrl.intercom.u.u.enable ? (@v.${i}.src == 2 ? !@ctrl.intercom.u.n.enable : @v.${i}.mixminus)"
                   " : (@v.${i}.src == 2 ? 0 : @v.${i}.mixminus)", 2),
    graph_src_mute("sources: virtual channels, the NDI out", "n", 1,
                   "@ctrl.intercom.n.n.enable ? (@v.${i}.src == 2 ? @v.${i}.mixminus : !@ctrl.intercom.n.u.enable)"
                   " : (@v.${i}.src == 2 ? @v.${i}.mixminus : 0)", 2),
    graph_src_mute("sources: virtual channels, the main mix", "m", 1,
                   "(@v.${i}.src != 2 && @ctrl.intercom.u.u.enable) || (@v.${i}.src == 2 && @ctrl.intercom.n.n.enable)", 2),
    graph_src_mute("sources: virtual channels, reverb and delay", "fx", 1,
                   "(@v.${i}.src != 2 && (@ctrl.intercom.u.u.enable || @v.${i}.mixminus))"
                   " || (@v.${i}.src == 2 && (@ctrl.intercom.n.n.enable || @v.${i}.mixminus))", 4),
    graph_src_mute("sources: virtual channels, the headphones", "aux", 1,
                   "@ctrl.intercom.${auxIdx+1}.${auxIdx+1}.enable ? (@v.${i}.src != 2 ? !@ctrl.intercom.${auxIdx+1}.u.enable"
                   " : !@ctrl.intercom.${auxIdx+1}.n.enable) : (@a.${auxIdx}.auxMixMode != 0 && @v.${i}.aux.${auxIdx}.mute)", 2),
]

GRAPH_FULL_SRC_PATCHES = GRAPH_PAD_MUTE_PATCHES + [
    ("sources: the players' input",
     "src: `(${i} == 2 && @p.${i}.src == 0 && @btStatus == 0) ? zero : playerSource${ch}(${i}, @p.${i}.src)`",
     "src: DLZMOD_srcBufExpr(0, i, ch)"),
    ("sources: the USB mix-minus",
     "let usbMixMinus = '((@p.0.src != 0 && @p.0.mixminus) || (@p.1.src != 0 && @p.1.mixminus))'",
     "let usbMixMinus = DLZMOD_mixMinusExpr('u')"),
    ("sources: the Bluetooth mix-minus",
     "let btMixMinus = '(@p.2.src == 0 && @p.2.mixminus)'",
     "let btMixMinus = DLZMOD_mixMinusExpr('b')"),
    ("sources: the NDI mix-minus",
     "let ndiMixMinus = '(@p.2.src == 2 && @p.2.mixminus)'",
     "let ndiMixMinus = DLZMOD_mixMinusExpr('n')"),
    ("sources: the NDI receiver",
     "enable: `@p.2.src == 2`",
     "enable: DLZMOD_srcAnyExpr('n')"),
    graph_src_mute("sources: the Bluetooth out", "b", 0,
                   "@ctrl.intercom.b.b.enable ? (${i} == 2 ? (@p.2.src == 0 ? @p.2.mixminus : (@p.2.src == 1 ? 1 : !@ctrl.intercom.b.n.enable))"
                   " : (@p.${i}.src == 0 ? 1 : !@ctrl.intercom.b.u.enable)) : (${i} == 2 && ${btMixMinus})", 2),
    graph_src_mute("sources: the USB out", "u", 0,
                   "@ctrl.intercom.u.u.enable ? (${i} == 2 ? (@p.2.src == 0 ? !@ctrl.intercom.u.b.enable : (@p.2.src == 1 ? 1 : !@ctrl.intercom.u.n.enable))"
                   " : (@p.${i}.src == 0 ? 1 : (@p.${i}.src == 0 ? 1 : @p.${i}.mixminus))) : (${i} != 2 && @p.${i}.src != 0 && @p.${i}.mixminus)", 2),
    graph_src_mute("sources: the NDI out", "n", 0,
                   "@ctrl.intercom.n.n.enable ? (${i} == 2 ? (@p.2.src == 0 ? !@ctrl.intercom.n.b.enable : (@p.2.src == 1 ? 1 : @p.2.mixminus))"
                   " : (@p.${i}.src == 0 ? 1 : !@ctrl.intercom.n.u.enable)) : (${i} == 2 && ${ndiMixMinus})", 2),
    graph_src_mute("sources: the main mix", "m", 0,
                   "${i} == 2 ? (@p.2.src == 0 && @ctrl.intercom.b.b.enable || @p.2.src == 2 && @ctrl.intercom.n.n.enable)"
                   " : (@p.${i}.src != 0 && @ctrl.intercom.u.u.enable)", 2),
    graph_src_mute("sources: reverb and delay", "fx", 0,
                   "${i} == 2 ? (@p.2.src == 0 && (@ctrl.intercom.b.b.enable || @p.2.mixminus)) || (@p.2.src == 2 && (@ctrl.intercom.n.n.enable || @p.2.mixminus))"
                   " : (@p.${i}.src != 0 && (@ctrl.intercom.u.u.enable || @p.${i}.mixminus))", 4),
    graph_src_mute("sources: the headphones", "aux", 0,
                   "@ctrl.intercom.${auxIdx+1}.${auxIdx+1}.enable ? (${i} == 2 ? (@p.${i}.src == 0 && !@ctrl.intercom.${auxIdx+1}.b.enable)"
                   " : (@p.${i}.src != 0 && !@ctrl.intercom.${auxIdx+1}.u.enable)) : (@a.${auxIdx}.auxMixMode != 0 && @p.${i}.aux.${auxIdx}.mute)", 2),
]

GRAPH_PATCHES = GRAPH_SPECTRUM_PATCHES + GRAPH_HEADPHONE_PATCHES + GRAPH_DUCK_PATCHES + GRAPH_SRC_PATCHES + [
    graph_duck_strip("ducking: the players ducked", 3, "p"),
    graph_duck_strip("ducking: the virtual channels ducked", 9, "v"),
    (
        "eq spectrum: virtual channels",
        "        workBufR, {type: 'MaxMeter', vu: `vuViDynIn${i}`, threshold: VU_THRESHOLD},\n",
        "        workBufR, {type: 'MaxMeter', vu: `vuViDynIn${i}`, threshold: VU_THRESHOLD},\n"
        "        DLZMOD_rtaTap(5 + i, [workBuf, workBufR]),\n",
    ),
    (
        # the fourth EQ band: every list of bands, the 4 strips' and the master's 6 (L and R of
        # the main mix, the USB and the NDI mix-minus). Its keys: "eq, four bands" in the app and
        # server patches. Bypassed while its gain is 0, as Mackie's bands
        "eq, four bands: the graph",
        "['b1', 'b2', 'b3']",
        "['b1', 'b2', 'b3', 'b4']",
        10,
    ),
] + GRAPH_ROBOT_PATCHES

# the full-size's graph: the spectrum, the headphones, ducking, and the fourth EQ band in its 9 lists of bands
GRAPH_FULL_PATCHES = GRAPH_SPECTRUM_PATCHES + GRAPH_HEADPHONE_PATCHES + GRAPH_DUCK_PATCHES + GRAPH_FULL_SRC_PATCHES + [
    graph_duck_strip("ducking: the players ducked", 5, "p"),
    (
        "eq, four bands: the full-size's graph",
        "['b1', 'b2', 'b3']",
        "['b1', 'b2', 'b3', 'b4']",
        9,
    ),
] + GRAPH_ROBOT_PATCHES

# target: (patches, the appended mod: one .js file or the parts.txt that lists its parts, stamp the
# mod version into it)
TARGETS = {
    "app": (APP_PATCHES, HERE / "app-mod" / "parts.txt", True),
    "server": (SERVER_PATCHES, HERE / "server-mod" / "parts.txt", False),
    "graph": (GRAPH_PATCHES, HERE / "graph-mod" / "dlzmod-graph.js", False),
    "graph-full": (GRAPH_FULL_PATCHES, HERE / "graph-mod" / "dlzmod-graph.js", False),
}


def mod_parts(mod):
    """The files a target appends, in order: the one .js file, or the parts its parts.txt lists (one
    name per line, # starts a comment). A list that cannot be read or names something other than a
    mod file next to it stops the patch: an app without some of its parts breaks the screen."""
    if mod.suffix == ".js":
        return [mod]
    try:
        lines = mod.read_text(encoding="utf-8").splitlines()
    except (OSError, ValueError) as e:
        sys.exit(f"{mod.parent.name}/{mod.name}: not read ({e}); nothing written")
    names = [n for n in (line.split("#", 1)[0].strip() for line in lines) if n]
    for n in names:
        if not re.fullmatch(r"dlzmod[A-Za-z0-9_-]*\.js", n) or names.count(n) != 1:
            sys.exit(f"{mod.parent.name}/{mod.name}: not a mod part, or listed twice: {n!r}; nothing written")
    if not names:
        sys.exit(f"{mod.parent.name}/{mod.name}: lists no parts; nothing written")
    return [mod.parent / n for n in names]


def read_mod(parts):
    """The parts joined, CRLF as LF: the text main() appends. A missing part stops the patch."""
    text = []
    for f in parts:
        try:
            text.append(f.read_bytes().decode("utf-8").replace("\r\n", "\n"))
        except (OSError, ValueError) as e:
            sys.exit(f"{f.parent.name}/{f.name}: not read ({e}); nothing written")
    return "".join(text)


def main():
    args = sys.argv[1:]
    check = args[:1] == ["--check"]
    if check:
        args = args[1:]
    if len(args) != 2 or args[0] not in TARGETS:
        sys.exit(__doc__)
    patches, mod_js, stamp = TARGETS[args[0]]
    # every part read before anything is written, also by --check: a missing one stops it here
    parts = mod_parts(mod_js) if mod_js else []
    mod = read_mod(parts)
    target = Path(args[1])
    orig = target.with_name(target.name + ".orig")
    if check:   # the stock file itself (or its kept original); nothing is written, not even .orig
        orig = orig if orig.exists() else target
    elif not orig.exists():
        write_atomic(orig, target.read_bytes())
    # bytes in, bytes out: no newline translation, so Windows and Linux builds are identical
    src = orig.read_bytes().decode("utf-8")

    # (what, anchor, replacement), with a fourth value when the anchor occurs that many times
    for what, anchor, repl, *times in patches:
        want = times[0] if times else 1
        n = src.count(anchor)
        if n != want:
            print(f"anchor for '{what}' found {n} times, expected {want}; nothing written", file=sys.stderr)
            sys.exit(ANCHOR_MISS)
        src = src.replace(anchor, repl)
        print(f"{'anchor ok' if check else 'patched'}: {what}")

    if mod_js is None:
        if check:
            print(f"check ok: {len(patches)} anchors in {orig}")
        else:
            write_atomic(target, src.encode("utf-8"))
            print(f"wrote {target} (original: {orig.name})")
        return

    name = parts[0].name + (f" and {len(parts) - 1} more parts" if len(parts) > 1 else "")
    note = ""
    if stamp:
        version = read_version()
        if mod.count(VERSION_PLACEHOLDER) != 1:
            sys.exit(f"{name}: expected one {VERSION_PLACEHOLDER}; nothing written")
        mod = mod.replace(VERSION_PLACEHOLDER, version)
        if mod.count(NOTES_PLACEHOLDER) != 1:
            sys.exit(f"{name}: expected one {NOTES_PLACEHOLDER}; nothing written")
        notes = version_notes(version)
        mod = mod.replace(NOTES_PLACEHOLDER, json.dumps(notes))
        note = f" ({version}, notes: {notes.count(chr(8226))} items)"
    if check:
        print(f"check ok: {len(patches)} anchors in {orig}, {name}{note}")
        return
    src += "\n;" + mod
    write_atomic(target, src.encode("utf-8"))
    print(f"appended {name}{note}; wrote {target} (original: {orig.name})")


if __name__ == "__main__":
    main()
