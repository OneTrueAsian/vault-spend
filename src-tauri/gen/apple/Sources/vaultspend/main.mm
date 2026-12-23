#import <UIKit/UIKit.h>
#include "bindings/bindings.h"

static const NSInteger PrivacyCoverTag = 0x5641554C;

// iOS takes the app switcher's picture of a page before the page can redraw, so the figures have to be
// covered natively, the moment the app stops being in front.
static void keepFiguresOutOfTheAppSwitcher(void) {
	NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
	[center addObserverForName:UISceneWillDeactivateNotification object:nil queue:nil usingBlock:^(NSNotification *note) {
		if (![note.object isKindOfClass:UIWindowScene.class]) return;
		for (UIWindow *window in ((UIWindowScene *)note.object).windows) {
			if ([window viewWithTag:PrivacyCoverTag]) continue;
			UIView *cover = [[UIView alloc] initWithFrame:window.bounds];
			cover.tag = PrivacyCoverTag;
			cover.backgroundColor = UIColor.systemBackgroundColor;
			cover.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
			[window addSubview:cover];
		}
	}];
	[center addObserverForName:UISceneDidActivateNotification object:nil queue:nil usingBlock:^(NSNotification *note) {
		if (![note.object isKindOfClass:UIWindowScene.class]) return;
		for (UIWindow *window in ((UIWindowScene *)note.object).windows) {
			[[window viewWithTag:PrivacyCoverTag] removeFromSuperview];
		}
	}];
}

int main(int argc, char * argv[]) {
	keepFiguresOutOfTheAppSwitcher();
	ffi::start_app();
	return 0;
}
