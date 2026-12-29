#import "SpikeTry.h"

@implementation SpikeTry

+ (nullable NSString *)catching:(void (NS_NOESCAPE ^)(void))block {
    @try {
        block();
        return nil;
    } @catch (NSException *exception) {
        return exception.name;
    } @catch (id other) {
        return @"not_an_nsexception";
    }
}

@end
