#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Swift cannot catch an Objective-C exception, and one that leaves the async test ends the runner (D-40).
@interface SpikeTry : NSObject

/// Runs the block. Gives nil, or the name of the exception it raised and nothing else of it: the text can quote a
/// label on the screen. A thrown object of another kind gives `not_an_nsexception`.
+ (nullable NSString *)catching:(void (NS_NOESCAPE ^)(void))block;

@end

NS_ASSUME_NONNULL_END
